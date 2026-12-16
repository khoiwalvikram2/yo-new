import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { generateOtpCode, inactiveAccountMessage, isPhoneIdentifier, loginLimitKey, phoneLimitKey } from './authRules.js'

describe('OTP code', () => {
  it('is always four digits, 1000 to 9999, as the player sites\' four-digit inputs expect', () => {
    for (let i = 0; i < 2000; i++) assert.match(generateOtpCode(), /^[1-9][0-9]{3}$/)
  })

  it('never draws from Math.random', (t) => {
    const mathRandom = t.mock.method(Math, 'random')
    for (let i = 0; i < 200; i++) generateOtpCode()
    assert.equal(mathRandom.mock.callCount(), 0)
  })

  it('asks the generator for the whole range and returns its pick unchanged', () => {
    const asked: Array<[number, number]> = []
    const pick = (answer: number) => (min: number, max: number) => {
      asked.push([min, max])
      return answer
    }
    assert.equal(generateOtpCode(pick(1000)), '1000')
    assert.equal(generateOtpCode(pick(9999)), '9999')
    // crypto.randomInt(min, max): min inclusive, max exclusive
    assert.deepEqual(asked, [[1000, 10000], [1000, 10000]])
  })
})

describe('account status', () => {
  it('lets only an active account through', () => {
    assert.equal(inactiveAccountMessage('active'), null)
  })

  it('refuses any other status with the messages login already uses', () => {
    assert.equal(inactiveAccountMessage('suspended'), 'Account is suspended. Please contact support.')
    assert.equal(inactiveAccountMessage('inactive'), 'Account is not active. Please contact support.')
    for (const status of ['', 'ACTIVE', 'deleted', null, undefined]) {
      assert.equal(inactiveAccountMessage(status), 'Account is not active. Please contact support.', String(status))
    }
  })
})

describe('login identifier', () => {
  it('is a phone when it is 6 to 15 digits with an optional leading +, otherwise a username', () => {
    for (const phone of ['9876543210', '+919876543210', '09876543210', '123456', '123456789012345']) {
      assert.equal(isPhoneIdentifier(phone), true, phone)
    }
    for (const username of ['ravi77', '12345', '1234567890123456', '98765 43210', '9876543210 ', '+', '']) {
      assert.equal(isPhoneIdentifier(username), false, username)
    }
  })
})

describe('limit keys', () => {
  it('reads one phone written in different ways as one number', () => {
    for (const phone of ['9876543210', '+919876543210', '919876543210', '09876543210', '+91 98765-43210', '00919876543210', ' +91 9876543210 ']) {
      assert.equal(phoneLimitKey(phone), '9876543210', phone)
    }
    assert.notEqual(phoneLimitKey('9876543211'), phoneLimitKey('9876543210'))
  })

  it('keys a password login the way the lookup finds the account: a phone by its number, a username ignoring case and spaces', () => {
    for (const typed of ['9876543210', '+919876543210', '919876543210', '09876543210', ' 9876543210 ']) {
      assert.equal(loginLimitKey(typed), loginLimitKey('9876543210'), typed)
    }
    for (const typed of ['Ravi77', 'RAVI77', ' ravi77 ', 'ravi77']) {
      assert.equal(loginLimitKey(typed), loginLimitKey('ravi77'), typed)
    }
    // A username is not reduced to its digits
    assert.notEqual(loginLimitKey('ravi77'), loginLimitKey('kiran77'))
    assert.notEqual(loginLimitKey('ravi77'), loginLimitKey('77'))
  })
})
