/**
 * The sign-in limits as authService applies them (common/attemptLimiter.ts), and the OTP password reset.
 *
 * No database: every db call is answered by a stub, and DATABASE_URL points at a closed local port before the
 * client is created, so nothing here can reach a real database. No OTP provider row can be read either, so no
 * message is sent. The limits are per process, so each test uses its own phones and names.
 */
import assert from 'node:assert/strict'
import test, { afterEach, beforeEach, mock } from 'node:test'
import bcrypt from 'bcryptjs'

process.env.DATABASE_URL = 'postgresql://unit-test@127.0.0.1:9/no_database'
// The existing per-number throttle (config.otp), pinned so the test does not depend on the local .env
process.env.OTP_MIN_SECONDS_BETWEEN_SENDS = '60'
process.env.OTP_MAX_PER_PHONE_PER_HOUR = '5'
const { db } = await import('../../../db/client.js')
const { loginWithOtp, loginWithPassword, requestOtp, resetPassword } = await import('./authService.js')

const tooMany = { message: 'Too many attempts. Please try again later.' }

let selects = 0
let otpInserts = 0
let selectAnswers: Array<() => unknown[]> = []
let updates: Array<Record<string, unknown>> = []
let hashedCodes: string[] = []

/** A query builder that accepts any chain and resolves to `result()`. */
function chain(result: () => unknown, onSet?: (values: Record<string, unknown>) => void) {
  const builder: any = {}
  for (const step of ['from', 'where', 'orderBy', 'limit', 'values', 'returning', 'onConflictDoUpdate', 'onConflictDoNothing']) {
    builder[step] = () => builder
  }
  builder.set = (values: Record<string, unknown>) => {
    onSet?.(values)
    return builder
  }
  builder.then = (resolve: any, reject: any) => Promise.resolve().then(result).then(resolve, reject)
  return builder
}

/** The next selects answer these rows in turn; after them, every select finds nothing. */
function answerSelects(...answers: unknown[][]) {
  selectAnswers = answers.map((rows) => () => rows)
}

beforeEach(() => {
  selects = 0
  otpInserts = 0
  selectAnswers = []
  updates = []
  hashedCodes = []
  mock.method(db as any, 'select', () => {
    selects++
    const answer = selectAnswers.shift()
    return chain(() => (answer ? answer() : []))
  })
  mock.method(db as any, 'insert', (table: any) => {
    // upsertOtp is the only insert that ends in onConflictDoUpdate; recordAudit's ends in returning()
    const builder = chain(() => [])
    const upsert = builder.onConflictDoUpdate
    builder.onConflictDoUpdate = (...args: unknown[]) => {
      otpInserts++
      return upsert(...args)
    }
    void table
    return builder
  })
  mock.method(db as any, 'update', () => chain(() => [{ tokenVersion: 8 }], (values) => updates.push(values)))
  for (const method of ['delete', 'execute', 'transaction']) {
    mock.method(db as any, method, () => {
      throw new Error(`unexpected db.${method} in a unit test`)
    })
  }
  // The OTP code is hashed before it is stored: catch it there, and skip the slow hash.
  mock.method(bcrypt as any, 'hash', async (value: string) => {
    hashedCodes.push(value)
    return `hashed:${value}`
  })
})

afterEach(() => mock.restoreAll())

test('password login: the 9th attempt in 15 minutes is refused before any lookup, however the name is typed', async () => {
  for (let i = 0; i < 8; i++) {
    await assert.rejects(loginWithPassword(i % 2 ? 'Nobody77' : ' nobody77 ', 'wrong-pass1', 'unit-site-a'), { message: 'Invalid credentials' })
  }
  const looked = selects
  await assert.rejects(loginWithPassword('nobody77', 'wrong-pass1', 'unit-site-a'), tooMany)
  await assert.rejects(loginWithPassword('NOBODY77', 'wrong-pass1', 'unit-site-a'), tooMany)
  assert.equal(selects, looked, 'a refused attempt looks nothing up')
  // Another tenant has its own count
  await assert.rejects(loginWithPassword('nobody77', 'wrong-pass1', 'unit-site-b'), { message: 'Invalid credentials' })
})

test('password login: one phone typed in different ways is one count', async () => {
  for (const typed of ['+917000000001', '917000000001', '07000000001', '7000000001']) {
    await assert.rejects(loginWithPassword(typed, 'wrong-pass1', 'unit-site-a'), { message: 'Invalid credentials' })
    await assert.rejects(loginWithPassword(typed, 'wrong-pass1', 'unit-site-a'), { message: 'Invalid credentials' })
  }
  await assert.rejects(loginWithPassword(' 7000000001 ', 'wrong-pass1', 'unit-site-a'), tooMany)
})

test('password login: attempts sent together cannot pass the limit', async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 30 }, () => loginWithPassword('burst77', 'wrong-pass1', 'unit-site-a')),
  )
  const messages = results.map((result) => (result.status === 'rejected' ? result.reason.message : 'signed in'))
  assert.equal(messages.filter((message) => message === 'Invalid credentials').length, 8)
  assert.equal(messages.filter((message) => message === tooMany.message).length, 22)
})

test('OTP login: after 5 wrong codes the next is refused without being checked, and a new OTP does not reset it', async () => {
  for (let i = 0; i < 5; i++) {
    await assert.rejects(loginWithOtp('7000000101', '1234', 'unit-site-a'), { message: 'Invalid or expired OTP' })
  }
  const looked = selects
  await assert.rejects(loginWithOtp('+917000000101', '1234', 'unit-site-a'), tooMany)
  assert.equal(selects, looked, 'a refused code is not checked')

  assert.deepEqual(await requestOtp('7000000101', 'unit-site-a', 'login'), { success: true, message: 'OTP sent' })
  await assert.rejects(loginWithOtp('7000000101', hashedCodes[0], 'unit-site-a'), tooMany)
  // Another tenant has its own count
  await assert.rejects(loginWithOtp('7000000101', '1234', 'unit-site-b'), { message: 'Invalid or expired OTP' })
})

test('OTP login: guesses sent together are counted before they are checked', async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) => loginWithOtp('7000000102', String(1000 + i), 'unit-site-a')),
  )
  const messages = results.map((result) => (result.status === 'rejected' ? result.reason.message : 'signed in'))
  assert.equal(messages.filter((message) => message === 'Invalid or expired OTP').length, 5)
  assert.equal(messages.filter((message) => message === tooMany.message).length, 15)
  assert.equal(selects, 5, 'only five codes were looked up')
})

test('OTP request: 5 per phone, tenant and purpose; 10 per phone whatever the tenant; the code is four digits from crypto', async (t) => {
  const mathRandom = t.mock.method(Math, 'random')
  for (let i = 0; i < 5; i++) await requestOtp('7000000201', 'unit-site-0', 'login')
  await assert.rejects(requestOtp('+917000000201', 'unit-site-0', 'login'), tooMany)
  // The tenant comes from a request header: naming new ones buys five more, then nothing
  for (let i = 1; i <= 5; i++) await requestOtp('7000000201', `unit-site-${i}`, 'login')
  await assert.rejects(requestOtp('7000000201', 'unit-site-6', 'login'), tooMany)
  await requestOtp('7000000202', 'unit-site-6', 'login') // another phone is not affected

  assert.equal(otpInserts, 11)
  assert.equal(hashedCodes.length, 11)
  for (const code of hashedCodes) assert.match(code, /^[1-9][0-9]{3}$/)
  assert.equal(mathRandom.mock.callCount(), 0)
})

test('OTP request: a request the existing throttle refuses is not counted a second time', async () => {
  const justSent = { sendsInWindow: 1, lastSentAt: new Date(), windowStartedAt: new Date() }
  for (let i = 0; i < 8; i++) {
    answerSelects([justSent])
    await assert.rejects(requestOtp('7000000301', 'unit-site-a', 'login'), /^Error: Please wait \d+ seconds? before requesting another OTP$/)
  }
  const hourFull = { sendsInWindow: 5, lastSentAt: new Date(Date.now() - 5 * 60_000), windowStartedAt: new Date(Date.now() - 10 * 60_000) }
  for (let i = 0; i < 3; i++) {
    answerSelects([hourFull])
    await assert.rejects(requestOtp('7000000301', 'unit-site-a', 'login'), { message: 'Too many OTP requests for this number. Please try again later.' })
  }
  assert.equal(otpInserts, 0)
  // None of those eleven used up this process's allowance
  for (let i = 0; i < 5; i++) await requestOtp('7000000301', 'unit-site-a', 'login')
  await assert.rejects(requestOtp('7000000301', 'unit-site-a', 'login'), tooMany)
  assert.equal(otpInserts, 5)
})

test('OTP request: a burst sent together sends at most five codes', async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 20 }, () => requestOtp('7000000401', 'unit-site-a', 'login')),
  )
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 5)
  const refused = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected')
  assert.equal(refused.length, 15)
  for (const result of refused) assert.equal(result.reason.message, tooMany.message)
  assert.equal(otpInserts, 5)
})

function otpRow() {
  return { id: 1, consumed: false, attempts: 0, expiresAt: new Date(Date.now() + 60_000), codeHash: 'stored-hash' }
}

function player(status: string) {
  return { id: 41, tenant: 'unit-site-a', status, phone: '7000000501', passwordHash: 'x', requirePasswordReset: false }
}

test('OTP password reset: an inactive account is refused with login\'s message, and its password is not changed', async () => {
  mock.method(bcrypt as any, 'compare', async () => true)
  for (const [status, message] of [
    ['suspended', 'Account is suspended. Please contact support.'],
    ['inactive', 'Account is not active. Please contact support.'],
  ]) {
    updates = []
    answerSelects([otpRow()], [player(status)])
    await assert.rejects(resetPassword('7000000501', '1234', 'new-pass12', 'unit-site-a'), { message })
    // The only write is the OTP being used up
    assert.deepEqual(updates.map((values) => Object.keys(values).sort()), [['attempts', 'consumed']])
  }
})

test('OTP password reset: the new password is saved, then the token version moves on so older sessions end', async () => {
  mock.method(bcrypt as any, 'compare', async () => true)
  answerSelects([otpRow()], [player('active')])
  assert.deepEqual(await resetPassword('7000000502', '1234', 'new-pass12', 'unit-site-a'), { success: true, message: 'Password reset successfully' })
  assert.deepEqual(updates.map((values) => Object.keys(values).sort()), [
    ['attempts', 'consumed'],
    ['passwordHash', 'requirePasswordReset'],
    ['tokenVersion'],
  ])
  assert.equal(updates[1].passwordHash, 'hashed:new-pass12')
})

test('OTP password reset: wrong codes count toward the same limit, per purpose', async () => {
  for (let i = 0; i < 5; i++) {
    await assert.rejects(resetPassword('7000000503', '1234', 'new-pass12', 'unit-site-a'), { message: 'Invalid or expired OTP' })
  }
  await assert.rejects(resetPassword('7000000503', '1234', 'new-pass12', 'unit-site-a'), tooMany)
  // The login purpose keeps its own count
  await assert.rejects(loginWithOtp('7000000503', '1234', 'unit-site-a'), { message: 'Invalid or expired OTP' })
})
