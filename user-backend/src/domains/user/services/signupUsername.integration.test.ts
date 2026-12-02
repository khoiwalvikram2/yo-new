/**
 * A player who signs up on the site chooses a username by the rule every new account follows (owner, 2026-11-19:
 * "ha new rule lgao"): small letters and digits only, no spaces, 3 to 50 characters, stored in small letters,
 * unique in the whitelabel. The full name is asked for separately and kept as the player's name; before, the
 * "Full Name" box WAS the username, so 163 of 706 local players have a username with a space in it.
 *
 *   - a name that breaks the rule is refused before a code is sent (no SMS billed for a signup that cannot finish);
 *   - a name that is taken, ignoring case, or that is some player's phone (it would sign in as that phone), likewise;
 *   - the full signup stores the username in small letters and the full name as the name;
 *   - the site's own check (checkUsernameAvailable, asked when the box is left) answers by the same rules.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts), inside a transaction
 * that is always rolled back.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/user/services/signupUsername.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { and } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { registerUser } = await import('./authService.js')
const { upsertOtp } = await import('../../../repos/otpRepo.js')
const { userQueryResolvers } = await import('../resolvers/queries.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const signup = (tenant: string, over: Record<string, unknown>) =>
  registerUser({ username: 'vfyfixsignup', name: 'Vfyfix Signup', phone: '+917419983001', password: 'vfyfix-Passw0rd', confirmPassword: 'vfyfix-Passw0rd', ...over } as any, tenant)
const otpRows = (tx: any, tenant: string) => tx.select().from(t.userOtps).where(eq(t.userOtps.tenant, tenant))
const ask = (tenant: string, username: string) => (userQueryResolvers as any).checkUsernameAvailable(null, { username }, { auth: { requestTenant: tenant } })

async function playerWith(tx: any, tenant: string, username: string, phone: string | null) {
  const [row] = await tx.insert(t.users).values({ tenant, name: `vfyfix ${username}`, username, phone, passwordHash: await bcrypt.hash('vfyfix-Other1', 4), status: 'active' }).returning()
  return row
}

test('a username that breaks the rule is refused before any code is sent', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    routeDbToTransaction(mock, db, tx)
    for (const username of ['Ravi Kumar', 'ravi_kumar', 'ravi.kumar', 'ravi-99', 'रवि']) {
      await assert.rejects(signup(f.tenant, { username }), { message: 'Username can only contain small letters and numbers' }, username)
    }
    await assert.rejects(signup(f.tenant, { username: 'ab' }), { message: 'Username must be at least 3 characters' })
    await assert.rejects(signup(f.tenant, { username: '   ' }), { message: 'Username is required' })
    await assert.rejects(signup(f.tenant, { username: 'x'.repeat(51) }), { message: 'Username must not exceed 50 characters' })
    assert.equal((await otpRows(tx, f.tenant)).length, 0, 'no code was sent')
    mock.restoreAll()
  })
})

test("a username that is taken, ignoring case, or that is a player's phone is refused before any code is sent", async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    await playerWith(tx, f.tenant, 'vfyfixtaken', '7419983101')
    routeDbToTransaction(mock, db, tx)
    await assert.rejects(signup(f.tenant, { username: 'VfyfixTaken' }), { message: 'This username is already taken' })
    await assert.rejects(signup(f.tenant, { username: '7419983101' }), { message: 'This username is already taken' })
    await assert.rejects(signup(f.tenant, { username: '917419983101' }), { message: 'This username is already taken' })
    assert.equal((await otpRows(tx, f.tenant)).length, 0, 'no code was sent')
    mock.restoreAll()
  })
})

test('the full signup keeps the username in small letters and the full name as the name', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    routeDbToTransaction(mock, db, tx)
    await upsertOtp({ phone: '+917419983201', code: '1234', purpose: 'register', expiresAt: new Date(Date.now() + 600_000), tenant: f.tenant })
    const done = await signup(f.tenant, { username: ' RaviKumar99 ', name: '  Ravi Kumar ', phone: '+917419983201', otp: '1234' })
    assert.equal(done.success, true)
    const [row] = await tx.select().from(t.users).where(and(eq(t.users.tenant, f.tenant), eq(t.users.phone, '7419983201')))
    assert.deepEqual([row.username, row.name], ['ravikumar99', 'Ravi Kumar'])
    mock.restoreAll()
  })
})

test('an older client that sends no name: the name is the username, as it was', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    routeDbToTransaction(mock, db, tx)
    await upsertOtp({ phone: '+917419983301', code: '4321', purpose: 'register', expiresAt: new Date(Date.now() + 600_000), tenant: f.tenant })
    await signup(f.tenant, { username: 'oldclient7', name: undefined, phone: '+917419983301', otp: '4321' })
    const [row] = await tx.select().from(t.users).where(and(eq(t.users.tenant, f.tenant), eq(t.users.phone, '7419983301')))
    assert.deepEqual([row.username, row.name], ['oldclient7', 'oldclient7'])
    mock.restoreAll()
  })
})

test("the site's own check answers by the same rules, in the request's whitelabel", async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx), other = await fixture(tx)
    await playerWith(tx, f.tenant, 'vfyfixheld', '7419983401')
    routeDbToTransaction(mock, db, tx)
    assert.deepEqual(await ask(f.tenant, 'Ravi Kumar'), { available: false, message: 'Username can only contain small letters and numbers' })
    assert.deepEqual(await ask(f.tenant, 'ab'), { available: false, message: 'Username must be at least 3 characters' })
    assert.deepEqual(await ask(f.tenant, ' VFYFIXHELD '), { available: false, message: 'This username is already taken' })
    assert.deepEqual(await ask(f.tenant, '7419983401'), { available: false, message: 'This username is already taken' })
    assert.deepEqual(await ask(f.tenant, 'vfyfixfree'), { available: true, message: null })
    assert.deepEqual(await ask(other.tenant, 'vfyfixheld'), { available: true, message: null }, 'another whitelabel may use it')
    mock.restoreAll()
  })
})
