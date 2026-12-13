/**
 * The sign-in limits (common/attemptLimiter.ts) and the OTP password reset, against a real database.
 *
 *   - an OTP reset refuses an inactive account with login's message, and leaves it as it was;
 *   - an OTP reset ends the session signed in before it (token_version moves on);
 *   - a password login is refused after 8 attempts in 15 minutes, even with the right password, and a success
 *     clears the count;
 *   - five wrong OTP codes lock the phone for the tenant and purpose, a new OTP does not unlock it, and guesses
 *     sent together are counted before they are checked.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts), inside a transaction
 * that is always rolled back. No OTP is sent: the OTP rows are written directly, never through requestOtp (it
 * reads the shared otp_providers table).
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/user/services/authAttemptLimits.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { and } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { loginWithOtp, loginWithPassword, resetPassword } = await import('./authService.js')
const { upsertOtp } = await import('../../../repos/otpRepo.js')
const { buildAuthContext } = await import('../../common/auth.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const tooMany = { message: 'Too many attempts. Please try again later.' }

async function playerWith(tx: any, tenant: string, username: string, password: string, phone: string, status = 'active') {
  const [row] = await tx.insert(t.users).values({ tenant, name: `vfylim ${username}`, username, phone, passwordHash: await bcrypt.hash(password, 4), status }).returning()
  await tx.insert(t.wallets).values({ tenant, userId: row.id, cash: '0', currency: 'INR' })
  return row
}

async function otpFor(tx: any, tenant: string, phone: string, purpose: 'login' | 'reset', code: string) {
  await tx.insert(t.userOtps).values({ tenant, phone, codeHash: await bcrypt.hash(code, 4), purpose, expiresAt: new Date(Date.now() + 600_000) })
}

async function otpRow(tx: any, tenant: string, phone: string, purpose: 'login' | 'reset') {
  const [row] = await tx.select().from(t.userOtps).where(and(eq(t.userOtps.tenant, tenant), eq(t.userOtps.phone, phone), eq(t.userOtps.purpose, purpose)))
  return row
}

test('an OTP password reset refuses an inactive account with login\'s message, and leaves it as it was', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const cases = [
      { player: await playerWith(tx, f.tenant, 'vfylim_susp', 'vfylim-Before1', '7419982001', 'suspended'), message: 'Account is suspended. Please contact support.' },
      { player: await playerWith(tx, f.tenant, 'vfylim_inact', 'vfylim-Before1', '7419982002', 'inactive'), message: 'Account is not active. Please contact support.' },
    ]
    for (const { player } of cases) await otpFor(tx, f.tenant, player.phone, 'reset', '2468')
    routeDbToTransaction(mock, db, tx)
    for (const { player, message } of cases) {
      await assert.rejects(loginWithPassword(player.phone, 'vfylim-Before1', f.tenant), { message })
      await assert.rejects(resetPassword(player.phone, '2468', 'vfylim-After22', f.tenant), { message })
    }
    mock.restoreAll()
    for (const { player } of cases) {
      const [saved] = await tx.select().from(t.users).where(eq(t.users.id, player.id))
      assert.equal(await bcrypt.compare('vfylim-Before1', saved.passwordHash), true, 'the password is unchanged')
      assert.equal(saved.tokenVersion, player.tokenVersion, 'the token version is unchanged')
    }
  })
})

test('an OTP password reset ends the session signed in before it; the new password signs in', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await playerWith(tx, f.tenant, 'vfylim_reset', 'vfylim-Before1', '7419982011')
    await otpFor(tx, f.tenant, '7419982011', 'reset', '2468')
    routeDbToTransaction(mock, db, tx)
    const request = (token: string) => ({ headers: { authorization: `Bearer ${token}`, 'x-tenant': f.tenant } })

    const before = await loginWithPassword('7419982011', 'vfylim-Before1', f.tenant)
    assert.equal((await buildAuthContext(request(before.token))).userId, player.id, 'the session works before the reset')

    assert.deepEqual(await resetPassword('7419982011', '2468', 'vfylim-After22', f.tenant), { success: true, message: 'Password reset successfully' })
    const ended = await buildAuthContext(request(before.token))
    assert.equal(ended.userId, null)
    assert.equal(ended.forceLoggedOut, true)

    await assert.rejects(loginWithPassword('7419982011', 'vfylim-Before1', f.tenant), { message: 'Invalid credentials' })
    const after = await loginWithPassword('7419982011', 'vfylim-After22', f.tenant)
    assert.equal((await buildAuthContext(request(after.token))).userId, player.id)
    mock.restoreAll()
  })
})

test('a password login is refused after 8 attempts in 15 minutes, even with the right password; a success clears the count', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx), other = await fixture(tx)
    await playerWith(tx, f.tenant, 'vfylim_phone', 'vfylim-Right1', '7419982021')
    await playerWith(tx, f.tenant, 'vfylim_name', 'vfylim-Right1', '7419982022')
    await playerWith(tx, other.tenant, 'vfylim_name', 'vfylim-Right1', '7419982023')
    routeDbToTransaction(mock, db, tx)

    // One phone typed four ways is one count: 7 wrong, then the right password is the 8th and clears it
    for (const typed of ['+917419982021', '917419982021', '07419982021', '7419982021', '+917419982021', '917419982021', '07419982021']) {
      await assert.rejects(loginWithPassword(typed, 'vfylim-Wrong9', f.tenant), { message: 'Invalid credentials' })
    }
    assert.ok((await loginWithPassword('7419982021', 'vfylim-Right1', f.tenant)).token)
    for (let i = 0; i < 8; i++) {
      await assert.rejects(loginWithPassword('7419982021', 'vfylim-Wrong9', f.tenant), { message: 'Invalid credentials' })
    }
    await assert.rejects(loginWithPassword('7419982021', 'vfylim-Right1', f.tenant), tooMany)

    // A username typed with other capitals and spaces is the same account, as the lookup reads it
    for (const typed of ['VfyLim_Name', ' vfylim_name ', 'VFYLIM_NAME', 'vfylim_Name']) {
      await assert.rejects(loginWithPassword(typed, 'vfylim-Wrong9', f.tenant), { message: 'Invalid credentials' })
      await assert.rejects(loginWithPassword(typed, 'vfylim-Wrong9', f.tenant), { message: 'Invalid credentials' })
    }
    await assert.rejects(loginWithPassword('vfylim_name', 'vfylim-Right1', f.tenant), tooMany)
    // Another tenant's account of the same name keeps its own count
    assert.ok((await loginWithPassword('vfylim_name', 'vfylim-Right1', other.tenant)).token)
    mock.restoreAll()
  })
})

test('five wrong OTP codes lock the phone for the tenant and purpose, and a new OTP does not unlock it', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    await playerWith(tx, f.tenant, 'vfylim_otp', 'vfylim-Right1', '7419982031')
    await otpFor(tx, f.tenant, '7419982031', 'login', '1357')
    routeDbToTransaction(mock, db, tx)
    for (let i = 0; i < 5; i++) {
      await assert.rejects(loginWithOtp('7419982031', '9999', f.tenant), { message: 'Invalid or expired OTP' })
    }
    // A new code, stored as requestOtp stores it: the row's own attempt count starts again at 0
    await upsertOtp({ phone: '7419982031', code: '2468', purpose: 'login', expiresAt: new Date(Date.now() + 600_000), tenant: f.tenant })
    await assert.rejects(loginWithOtp('7419982031', '2468', f.tenant), tooMany)
    mock.restoreAll()
    const row = await otpRow(tx, f.tenant, '7419982031', 'login')
    assert.equal(row.attempts, 0, 'the refused code was never checked')
    assert.equal(row.consumed, false)
    routeDbToTransaction(mock, db, tx)
    // The reset purpose keeps its own count
    await assert.rejects(resetPassword('7419982031', '2468', 'vfylim-After22', f.tenant), { message: 'Invalid or expired OTP' })
    mock.restoreAll()
  })
})

test('OTP guesses sent together are counted before they are checked: the right code sent ninth is not checked', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    await playerWith(tx, f.tenant, 'vfylim_burst', 'vfylim-Right1', '7419982041')
    await otpFor(tx, f.tenant, '7419982041', 'login', '1357')
    routeDbToTransaction(mock, db, tx)
    const guesses = ['1000', '1001', '1002', '1003', '1004', '1005', '1006', '1007', '1357', '1008', '1009', '1010']
    const results = await Promise.allSettled(guesses.map((code) => loginWithOtp('7419982041', code, f.tenant)))
    const messages = results.map((result) => (result.status === 'rejected' ? result.reason.message : 'signed in'))
    assert.deepEqual(messages, [...Array(5).fill('Invalid or expired OTP'), ...Array(7).fill(tooMany.message)])
    mock.restoreAll()
    // The row's own count is read and then written, so checks run together can each write 1 over the others; it
    // cannot bound guesses sent together, which is why the count before the check exists. The right code was
    // never checked, so the OTP is still unused.
    const row = await otpRow(tx, f.tenant, '7419982041', 'login')
    assert.equal(row.consumed, false)
  })
})
