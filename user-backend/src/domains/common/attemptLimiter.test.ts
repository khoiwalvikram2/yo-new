import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { TOO_MANY_ATTEMPTS_MESSAGE, createAttemptLimiter, createAuthAttemptLimits } from './attemptLimiter.js'

const MINUTE = 60 * 1000
const tooMany = { message: 'Too many attempts. Please try again later.' }
const PHONE = '9876543210'
const SITE = 'site-a'

describe('attempt limiter', () => {
  it('uses the message the player sites show for every limit', () => {
    assert.equal(TOO_MANY_ATTEMPTS_MESSAGE, tooMany.message)
  })

  it('counts up to max attempts per key inside the window and refuses the next', () => {
    const limiter = createAttemptLimiter({ max: 3, windowMs: 1000, maxKeys: 10 })
    assert.deepEqual([0, 1, 2, 3, 999].map((now) => limiter.tryConsume('a', now)), [true, true, true, false, false])
  })

  it('does not count a refused attempt; room returns as counted attempts leave the window', () => {
    const limiter = createAttemptLimiter({ max: 2, windowMs: 1000, maxKeys: 10 })
    assert.equal(limiter.tryConsume('a', 0), true)
    assert.equal(limiter.tryConsume('a', 400), true)
    assert.equal(limiter.tryConsume('a', 999), false)
    assert.equal(limiter.tryConsume('a', 1000), true) // the attempt at 0 is a full window old
    assert.equal(limiter.tryConsume('a', 1399), false) // 400 and 1000 are still inside
    assert.equal(limiter.tryConsume('a', 1400), true)
  })

  it('canConsume answers what tryConsume would, without counting', () => {
    const limiter = createAttemptLimiter({ max: 2, windowMs: 1000, maxKeys: 10 })
    for (let i = 0; i < 10; i++) assert.equal(limiter.canConsume('a', 0), true)
    assert.equal(limiter.tryConsume('a', 0), true)
    assert.equal(limiter.tryConsume('a', 1), true)
    assert.equal(limiter.canConsume('a', 2), false)
    assert.equal(limiter.canConsume('a', 1000), true)
    assert.equal(limiter.canConsume('b', 2), true)
  })

  it('keeps keys apart, and clear() forgets one key only', () => {
    const limiter = createAttemptLimiter({ max: 1, windowMs: 1000, maxKeys: 10 })
    assert.equal(limiter.tryConsume('a', 0), true)
    assert.equal(limiter.tryConsume('b', 0), true)
    assert.equal(limiter.tryConsume('a', 1), false)
    limiter.clear('a')
    assert.equal(limiter.tryConsume('a', 2), true)
    assert.equal(limiter.tryConsume('b', 2), false)
  })

  it('drops keys once all their attempts have left the window', () => {
    const limiter = createAttemptLimiter({ max: 5, windowMs: 1000, maxKeys: 1000 })
    for (let i = 0; i < 100; i++) limiter.tryConsume(`k${i}`, i)
    assert.equal(limiter.size(), 100)
    limiter.tryConsume('late', 1500)
    limiter.tryConsume('later', 2500)
    assert.ok(limiter.size() <= 2, `still holds ${limiter.size()} keys`)
  })

  it('never holds more than maxKeys, forgetting first the keys not attempted recently', () => {
    const limiter = createAttemptLimiter({ max: 1, windowMs: 1000, maxKeys: 10 })
    assert.equal(limiter.tryConsume('quiet', 0), true)
    for (let i = 0; i < 4; i++) limiter.tryConsume(`few${i}`, 1)
    assert.equal(limiter.tryConsume('quiet', 2), false) // a handful of other keys does not push it out
    for (let i = 0; i < 500; i++) {
      limiter.tryConsume(`flood${i}`, 3)
      assert.ok(limiter.size() <= 10, `holds ${limiter.size()} keys`)
    }
    assert.equal(limiter.tryConsume('quiet', 4), true) // forgotten under the flood, so it starts again
  })

  it('keeps the count of a key that is still being attempted through a flood of other keys', () => {
    const limiter = createAttemptLimiter({ max: 200, windowMs: 1_000_000, maxKeys: 10 })
    for (let i = 0; i < 200; i++) {
      assert.equal(limiter.tryConsume('busy', i), true)
      limiter.tryConsume(`flood${i}`, i)
    }
    assert.equal(limiter.tryConsume('busy', 200), false)
  })
})

describe('OTP request limit', () => {
  it('allows 5 requests per phone, tenant and purpose in 15 minutes, then refuses with a clear message', () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 5; i++) limits.countOtpRequest(PHONE, SITE, 'login', i * MINUTE)
    assert.throws(() => limits.countOtpRequest(PHONE, SITE, 'login', 5 * MINUTE), tooMany)
    assert.throws(() => limits.countOtpRequest(PHONE, SITE, 'login', 15 * MINUTE - 1), tooMany)
    limits.countOtpRequest(PHONE, SITE, 'login', 15 * MINUTE) // the first request is now 15 minutes old
    assert.throws(() => limits.countOtpRequest(PHONE, SITE, 'login', 15 * MINUTE + 1), tooMany)
  })

  it('counts another phone, tenant or purpose separately', () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 5; i++) limits.countOtpRequest(PHONE, SITE, 'login', 0)
    limits.countOtpRequest('9876543211', SITE, 'login', 0)
    limits.countOtpRequest(PHONE, 'site-b', 'login', 0)
    limits.countOtpRequest(PHONE, SITE, 'reset', 0)
    limits.countOtpRequest(PHONE, SITE, 'register', 0)
    assert.throws(() => limits.countOtpRequest(PHONE, SITE, 'login', 0), tooMany)
  })

  it('caps one phone at 10 requests in 15 minutes however the tenant and purpose are varied', () => {
    // The tenant is read from a request header, so a caller can name a new one on every request
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 10; i++) limits.countOtpRequest(PHONE, `made-up-site-${i}`, 'login', i * 1000)
    assert.throws(() => limits.countOtpRequest(PHONE, 'made-up-site-10', 'login', 11 * 1000), tooMany)
    assert.throws(() => limits.countOtpRequest('+919876543210', 'yet-another-site', 'reset', 12 * 1000), tooMany)
    limits.countOtpRequest('9876543211', 'made-up-site-10', 'login', 12 * 1000) // another phone is not affected
    limits.countOtpRequest(PHONE, 'made-up-site-11', 'login', 15 * MINUTE) // the first request is now 15 minutes old
  })

  it('counts a refused request nowhere: the phone-wide cap does not use up the tenant\'s own allowance', () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 10; i++) limits.countOtpRequest(PHONE, `other-site-${i}`, 'login', 0)
    for (let i = 1; i <= 3; i++) assert.throws(() => limits.countOtpRequest(PHONE, SITE, 'login', i), tooMany)
    // The phone-wide requests have left the window; the three refused ones were never counted for SITE
    for (let i = 0; i < 5; i++) limits.countOtpRequest(PHONE, SITE, 'login', 15 * MINUTE)
    assert.throws(() => limits.countOtpRequest(PHONE, SITE, 'login', 15 * MINUTE), tooMany)
  })

  it('counts one phone written in different ways as the same phone', () => {
    const limits = createAuthAttemptLimits()
    for (const phone of ['9876543210', '+919876543210', '919876543210', '09876543210', '+91 98765-43210']) {
      limits.countOtpRequest(phone, SITE, 'login', 0)
    }
    assert.throws(() => limits.countOtpRequest('9876543210', SITE, 'login', 0), tooMany)
    assert.throws(() => limits.countOtpRequest(' +91 9876543210 ', ' site-a ', 'login', 0), tooMany)
    assert.throws(() => limits.countOtpRequest('00919876543210', SITE, 'login', 0), tooMany)
  })
})

describe('OTP wrong-code limit', () => {
  const wrongCode = async () => ({ valid: false })
  const rightCode = async () => ({ valid: true })

  it('refuses a 6th check after 5 wrong codes in 15 minutes, without running it', async () => {
    const limits = createAuthAttemptLimits()
    let checksRun = 0
    const countedWrongCode = async () => {
      checksRun++
      return { valid: false, reason: 'INVALID' }
    }
    for (let i = 0; i < 5; i++) {
      assert.deepEqual(await limits.checkOtp(PHONE, SITE, 'login', i * MINUTE, countedWrongCode), { valid: false, reason: 'INVALID' })
    }
    await assert.rejects(limits.checkOtp(PHONE, SITE, 'login', 5 * MINUTE, countedWrongCode), tooMany)
    await assert.rejects(limits.checkOtp(PHONE, SITE, 'login', 6 * MINUTE, rightCode), tooMany)
    assert.equal(checksRun, 5)
  })

  it('is not reset by requesting a new OTP', async () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 5; i++) await limits.checkOtp(PHONE, SITE, 'login', 0, wrongCode)
    limits.countOtpRequest(PHONE, SITE, 'login', MINUTE)
    await assert.rejects(limits.checkOtp(PHONE, SITE, 'login', 2 * MINUTE, rightCode), tooMany)
  })

  it('is cleared by a correct code', async () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 4; i++) await limits.checkOtp(PHONE, SITE, 'login', 0, wrongCode)
    assert.deepEqual(await limits.checkOtp(PHONE, SITE, 'login', 1, rightCode), { valid: true })
    for (let i = 0; i < 5; i++) await limits.checkOtp(PHONE, SITE, 'login', 2, wrongCode)
    await assert.rejects(limits.checkOtp(PHONE, SITE, 'login', 3, wrongCode), tooMany)
  })

  it('counts a check before it runs, so guesses sent together cannot pass the limit', async () => {
    const limits = createAuthAttemptLimits()
    let checksRun = 0
    const slowWrongCode = () => new Promise<{ valid: boolean }>((resolve) => {
      checksRun++
      setImmediate(() => resolve({ valid: false }))
    })
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () => limits.checkOtp(PHONE, SITE, 'login', 0, slowWrongCode)),
    )
    assert.equal(checksRun, 5)
    assert.equal(results.filter((result) => result.status === 'rejected').length, 45)
  })

  it('keeps the attempt counted when the check itself fails', async () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 5; i++) {
      await assert.rejects(limits.checkOtp(PHONE, SITE, 'login', 0, async () => { throw new Error('db down') }), { message: 'db down' })
    }
    await assert.rejects(limits.checkOtp(PHONE, SITE, 'login', 0, rightCode), tooMany)
  })

  it('lets checks through again once 15 minutes have passed', async () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 5; i++) await limits.checkOtp(PHONE, SITE, 'login', 0, wrongCode)
    await assert.rejects(limits.checkOtp(PHONE, SITE, 'login', 15 * MINUTE - 1, wrongCode), tooMany)
    assert.deepEqual(await limits.checkOtp(PHONE, SITE, 'login', 15 * MINUTE, rightCode), { valid: true })
  })

  it('counts another phone, tenant or purpose separately, and one phone written differently as the same', async () => {
    const limits = createAuthAttemptLimits()
    for (const phone of ['9876543210', '+919876543210', '919876543210', '09876543210', '+91 98765-43210']) {
      await limits.checkOtp(phone, SITE, 'login', 0, wrongCode)
    }
    await assert.rejects(limits.checkOtp(PHONE, SITE, 'login', 0, wrongCode), tooMany)
    await limits.checkOtp('9876543211', SITE, 'login', 0, wrongCode)
    await limits.checkOtp(PHONE, 'site-b', 'login', 0, wrongCode)
    await limits.checkOtp(PHONE, SITE, 'reset', 0, wrongCode)
    await limits.checkOtp(PHONE, SITE, 'register', 0, wrongCode)
  })
})

describe('password login limit', () => {
  it('refuses a 9th attempt after 8 in 15 minutes for an identifier and tenant', () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 8; i++) limits.countPasswordAttempt('ravi77', SITE, i * MINUTE)
    assert.throws(() => limits.countPasswordAttempt('ravi77', SITE, 8 * MINUTE), tooMany)
    assert.throws(() => limits.countPasswordAttempt('ravi77', SITE, 15 * MINUTE - 1), tooMany)
    limits.countPasswordAttempt('ravi77', SITE, 15 * MINUTE) // the first attempt is now 15 minutes old
  })

  it('is cleared by a successful login', () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 8; i++) limits.countPasswordAttempt('ravi77', SITE, 0)
    limits.clearPasswordAttempts('ravi77', SITE)
    for (let i = 0; i < 8; i++) limits.countPasswordAttempt('ravi77', SITE, 1)
    assert.throws(() => limits.countPasswordAttempt('ravi77', SITE, 2), tooMany)
  })

  it('counts another identifier or tenant separately; usernames are not reduced to their digits', () => {
    const limits = createAuthAttemptLimits()
    for (let i = 0; i < 8; i++) limits.countPasswordAttempt('ravi77', SITE, 0)
    limits.countPasswordAttempt('kiran77', SITE, 0)
    limits.countPasswordAttempt('ravi77', 'site-b', 0)
    assert.throws(() => limits.countPasswordAttempt('ravi77', SITE, 0), tooMany)
  })

  it('counts a username typed with other capitals or spaces as the same account, as the lookup does', () => {
    const limits = createAuthAttemptLimits()
    for (const typed of ['Ravi77', 'RAVI77', ' ravi77 ', 'rAvI77']) {
      limits.countPasswordAttempt(typed, SITE, 0)
      limits.countPasswordAttempt(typed, SITE, 0)
    }
    assert.throws(() => limits.countPasswordAttempt('ravi77', SITE, 0), tooMany)
    limits.clearPasswordAttempts('RAVI77', SITE)
    limits.countPasswordAttempt('ravi77', SITE, 1)
  })

  it('counts a phone identifier written in different ways as the same account', () => {
    const limits = createAuthAttemptLimits()
    for (const phone of ['9876543210', '+919876543210', '919876543210', '09876543210']) {
      limits.countPasswordAttempt(phone, SITE, 0)
      limits.countPasswordAttempt(phone, SITE, 0)
    }
    assert.throws(() => limits.countPasswordAttempt('9876543210', SITE, 0), tooMany)
    limits.clearPasswordAttempts('+919876543210', SITE)
    limits.countPasswordAttempt('9876543210', SITE, 1)
  })
})
