import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyQtechPassKey } from './qtechPassKey.js'

const secret = 'isolated-qtech-pass-key'

test('the exact pass-key matches', () => {
  assert.equal(verifyQtechPassKey(secret, secret), true)
})

test('anything else is refused', () => {
  for (const received of [
    secret + ' ', ' ' + secret, secret.toUpperCase(), secret.slice(0, -1), secret + 'x', 'Bearer ' + secret, '', 'x',
  ]) {
    assert.equal(verifyQtechPassKey(received, secret), false, JSON.stringify(received))
  }
})

test('a missing header or an unset secret never matches', () => {
  for (const received of [undefined, null, 42, ['a'], {}]) assert.equal(verifyQtechPassKey(received, secret), false, String(received))
  assert.equal(verifyQtechPassKey('', ''), false)
  assert.equal(verifyQtechPassKey(secret, ''), false)
  assert.equal(verifyQtechPassKey(secret, null), false)
  assert.equal(verifyQtechPassKey(secret, undefined), false)
})

test('different lengths are compared without throwing', () => {
  assert.equal(verifyQtechPassKey('a'.repeat(10_000), secret), false)
  assert.equal(verifyQtechPassKey('é', 'e'), false)
})
