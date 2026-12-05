import { test } from 'vitest'
import assert from 'node:assert/strict'
import { sentenceCase } from './sentenceCase'

test('a status word the server sends in capitals reads in sentence case', () => {
  assert.equal(sentenceCase('DISABLED'), 'Disabled')
  assert.equal(sentenceCase('SHARING'), 'Sharing')
  assert.equal(sentenceCase('PENDING_REVIEW'), 'Pending review')
  assert.equal(sentenceCase('in-progress'), 'In progress')
  assert.equal(sentenceCase('Active'), 'Active')
})

test('short abbreviations stay as they are, and nothing becomes an empty word', () => {
  assert.equal(sentenceCase('P_L'), 'P/L')
  assert.equal(sentenceCase('OTP'), 'OTP')
  assert.equal(sentenceCase('SMS_OTP'), 'SMS OTP')
  assert.equal(sentenceCase('CRM'), 'CRM')
  assert.equal(sentenceCase(''), '')
  assert.equal(sentenceCase(null), '')
  assert.equal(sentenceCase(undefined), '')
})
