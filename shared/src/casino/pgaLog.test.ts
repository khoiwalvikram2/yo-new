import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PGA_LOG_MAX_LINE, pgaLogBody, pgaLogHeaders, pgaLogShort, pgaLogUrl, pgaLogValue, pgaTraceFromEnv, pgaTraceId, pgaTraceLine,
} from './pgaLog.js'

test('PGA_LOG: 0/off/false/no switch the trace off, 1/on/true/yes on, anything else keeps the caller\'s default', () => {
  for (const off of ['0', 'off', 'OFF', ' false ', 'no']) assert.equal(pgaTraceFromEnv(off, true), false, off)
  for (const on of ['1', 'on', 'True', ' yes ']) assert.equal(pgaTraceFromEnv(on, false), true, on)
  for (const other of [undefined, null, '', '  ', 'maybe']) {
    assert.equal(pgaTraceFromEnv(other, true), true)
    assert.equal(pgaTraceFromEnv(other, false), false)
  }
})

test('the key id and the signature are printed shortened; the timestamp whole', () => {
  const signature = 'a'.repeat(64)
  const headers = pgaLogHeaders({ key: 'st_live_key_1234567890', timestamp: '1764900000000', signature })
  assert.deepEqual(headers, { 'x-agg-key': 'st_l***(22)', 'x-agg-timestamp': '1764900000000', 'x-agg-signature': 'aaaa***(64)' })
  assert.equal(pgaLogShort('short'), '***', 'a short value shows nothing')
  assert.equal(pgaLogShort('aaaa***(64)'), 'aaaa***(64)', 'shortening twice changes nothing')
  assert.equal(pgaLogShort('***'), '***')
  assert.deepEqual(pgaLogHeaders({}), { 'x-agg-key': undefined, 'x-agg-timestamp': undefined, 'x-agg-signature': undefined })
})

test('a game URL keeps its host, path and parameter names; the session token is shortened', () => {
  const url = 'https://games.provider.example/play/slot?token=abcdefghijklmnopqrstuvwxyz0123456789&lang=en&mode=real#sid=xyz'
  const printed = pgaLogUrl(url)
  assert.equal(printed, 'https://games.provider.example/play/slot?token=abcd***(36)&lang=en&mode=real#***')
  assert.equal(pgaLogUrl('https://games.provider.example/launch/' + 'T'.repeat(40)), 'https://games.provider.example/launch/TTTT***(40)')
  assert.equal(pgaLogUrl('https://operator.example/v1/launch'), 'https://operator.example/v1/launch', 'a plain URL is unchanged')
  assert.equal(pgaLogUrl('not a url'), 'not a url')
})

test('bodies print as fields: credential-named values shortened, URLs made safe, long strings and lists cut', () => {
  const printed = pgaLogValue({
    code: 'OK',
    gameUrl: 'https://g.example/p?token=' + 'x'.repeat(30),
    apiSecret: 'super-secret-value-123',
    nested: { password: 'hunter2-hunter2', amount: '10.25', empty: null, on: true, n: 3 },
    rows: Array.from({ length: 9 }, (_, i) => ({ id: i })),
    note: 'n'.repeat(700),
    skipped: undefined,
  }) as Record<string, any>
  assert.equal(printed.code, 'OK')
  assert.equal(printed.gameUrl, 'https://g.example/p?token=xxxx***(30)')
  assert.equal(printed.apiSecret, 'supe***(22)')
  assert.deepEqual(printed.nested, { password: 'hunt***(15)', amount: '10.25', empty: null, on: true, n: 3 })
  assert.deepEqual(printed.rows, [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, '...(+4 more)'])
  assert.equal(printed.note, 'n'.repeat(600) + '...(+100 chars)')
  assert.equal('skipped' in printed, false)
  assert.equal(pgaLogValue(Buffer.from('abc')), '<3 bytes>')
})

test('a body is read as JSON when it is JSON, else kept as text', () => {
  assert.deepEqual(pgaLogBody(Buffer.from('{"txId":"01A","debit":{"amount":"1.00"}}')), { txId: '01A', debit: { amount: '1.00' } })
  assert.equal(pgaLogBody('<html>502</html>'), '<html>502</html>')
  assert.equal(pgaLogBody(''), '')
  assert.equal(pgaLogBody(null), null)
})

test('a trace line is one line: the tag, then JSON, capped in size', () => {
  const line = pgaTraceLine('IN', 'request', { id: 'ab12', endpoint: 'balance', body: { playerId: '7' } })
  assert.equal(line, '[PGA IN] request {"id":"ab12","endpoint":"balance","body":{"playerId":"7"}}')
  assert.equal(line.includes('\n'), false)
  const huge = pgaTraceLine('OUT', 'response', Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, 'v'.repeat(500)])))
  assert.ok(huge.length < PGA_LOG_MAX_LINE + 80, `capped (${huge.length})`)
  assert.match(huge, /\.\.\.\(\+\d+ chars\)$/)
  assert.match(pgaTraceLine('IN', 'request', { body: 'x'.repeat(2000) }, 100), /^\[PGA IN\] request .{100}\.\.\.\(\+\d+ chars\)$/)
  assert.match(pgaTraceId(), /^[0-9a-f]{8}$/)
})
