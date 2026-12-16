import test from 'node:test'
import assert from 'node:assert/strict'
import { QT_LOG_MAX_REFUSED_LINE, qtLogFingerprint, qtTraceEnabled, qtTraceFromEnv, qtTraceLine } from './qtechLog.js'

const SESSION = '3b03c260-2cf4-44c2-9706-8b3542590853'

test('QT_LOG is on unless switched off', () => {
  for (const value of [undefined, null, '', '1', 'on', 'yes', 'TRUE', 'typo']) assert.equal(qtTraceFromEnv(value), true, String(value))
  for (const value of ['0', 'off', 'false', 'no', ' OFF ']) assert.equal(qtTraceFromEnv(value), false, value)
  const saved = process.env.QT_LOG
  try {
    delete process.env.QT_LOG
    assert.equal(qtTraceEnabled(), true, 'unset is on')
    process.env.QT_LOG = 'off'
    assert.equal(qtTraceEnabled(), false, 'read at call time')
  } finally {
    if (saved === undefined) delete process.env.QT_LOG
    else process.env.QT_LOG = saved
  }
})

test('a line is the tag, the kind and the fields as JSON', () => {
  const line = qtTraceLine('IN', 'request', { id: 'ab12', endpoint: 'balance', status: 200 })
  assert.equal(line, '[QT IN] request {"id":"ab12","endpoint":"balance","status":200}')
  assert.match(qtTraceLine('OUT', 'response', {}), /^\[QT OUT\] response /)
  assert.match(qtTraceLine('LAUNCH', 'request', {}), /^\[QT LAUNCH\] request /)
})

test('sessions, tokens and credentials are shortened wherever they sit', () => {
  const line = qtTraceLine('OUT', 'request', {
    walletSession: SESSION,
    session: SESSION,
    body: { walletSessionId: SESSION, nested: [{ access_token: 'eyJhbGciOiJIUzI1NiJ9.payload.sig' }] },
    password: 'p&ss=word-123',
    'pass-key': 'ABCDEFGHIJKLMNOPQ',
    authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
  })
  assert.equal(line.includes(SESSION), false, line)
  assert.equal(line.includes('payload.sig'), false, line)
  assert.equal(line.includes('p&ss=word'), false, line)
  assert.equal(line.includes('ABCDEFGHIJKLMNOPQ'), false, line)
  // The short form is the same everywhere, so one launch can be followed through its callbacks.
  assert.equal(line.split('3b03***(36)').length - 1, 3, line)
})

test('fields that only look alike are printed whole', () => {
  const line = qtTraceLine('IN', 'request', {
    auth: 'wrong pass-key', keyLen: 17, keyFp: 'a1b2c3d4', walletType: 'cash',
    body: { txnId: 'TXN-123456789012', roundId: 'R-1', gameId: 'JIL-3luckypiggy', amount: 1 },
  })
  for (const whole of ['wrong pass-key', '"keyLen":17', 'a1b2c3d4', '"walletType":"cash"', 'TXN-123456789012', 'JIL-3luckypiggy']) {
    assert.equal(line.includes(whole), true, `${whole} in ${line}`)
  }
})

test('a URL keeps its host and path, its long query values are shortened', () => {
  const url = `https://games.qtplatform.example/launch/abc?gameId=JIL-x&token=${SESSION}&lang=en`
  const line = qtTraceLine('OUT', 'response', { body: { url } })
  assert.equal(line.includes(SESSION), false, line)
  assert.equal(line.includes('https://games.qtplatform.example/launch/abc'), true, line)
  assert.equal(line.includes('lang=en'), true, line)
})

test('a refused request gets a short line', () => {
  const line = qtTraceLine('IN', 'request', { url: '/qtech/transactions?' + 'x'.repeat(5000) }, QT_LOG_MAX_REFUSED_LINE)
  assert.ok(line.length < QT_LOG_MAX_REFUSED_LINE + 100, String(line.length))
})

test('the fingerprint is 8 hex chars, stable, and differs between keys', () => {
  assert.match(qtLogFingerprint('key-one'), /^[0-9a-f]{8}$/)
  assert.equal(qtLogFingerprint('key-one'), qtLogFingerprint('key-one'))
  assert.notEqual(qtLogFingerprint('key-one'), qtLogFingerprint('key-two'))
})
