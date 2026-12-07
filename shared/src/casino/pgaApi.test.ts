import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import {
  centsToPgaAmount, checkPgaSignature, pgaAmountToCents, pgaListAll, pgaPost, pgaSetPlayerStatus, pgaSign, pgaSignedAmountToCents,
  pgaTerminateSession, PGA_PAGE_LIMIT_MAX,
} from './pgaApi.js'

const SECRET = 'test-secret'
const KEY = 'st_testkey'

test('signature = lowercase hex HMAC_SHA256(secret, timestamp + "." + rawBody) (guide §2.2)', () => {
  const raw = '{"playerId":"p123","currency":"INR"}'
  const ts = '1764900000000'
  const expected = createHmac('sha256', SECRET).update(ts + '.' + raw).digest('hex')
  assert.equal(pgaSign(SECRET, ts, raw), expected)
  assert.equal(pgaSign(SECRET, ts, Buffer.from(raw, 'utf8')), expected)
  assert.match(expected, /^[0-9a-f]{64}$/)
})

test('checkPgaSignature: genuine, tampered, stale, wrong key, uppercase hex', () => {
  const now = 1_764_900_000_000
  const raw = Buffer.from('{"txId":"01ABC","debit":{"amount":"1.00","kind":"BET"}}', 'utf8')
  const ts = String(now - 1000)
  const sig = pgaSign(SECRET, ts, raw)
  const base = { secret: SECRET, keyId: KEY, headerKey: KEY, headerTimestamp: ts, headerSignature: sig, rawBody: raw, now }
  assert.equal(checkPgaSignature(base), null)
  assert.equal(checkPgaSignature({ ...base, headerSignature: sig.toUpperCase() }), null, 'compared as lowercase')
  // One byte changed in the body: the §9 case 2 tamper test.
  assert.equal(checkPgaSignature({ ...base, rawBody: Buffer.from(raw.toString().replace('1.00', '9.00')) }), 'bad_signature')
  // Re-serialised JSON (different whitespace) must not verify either.
  assert.equal(checkPgaSignature({ ...base, rawBody: JSON.stringify(JSON.parse(raw.toString()), null, 1) }), 'bad_signature')
  // The timestamp is now - 1 s.
  assert.equal(checkPgaSignature({ ...base, now: now + 299_000 }), null, 'exactly 300 s apart is inside the window')
  assert.equal(checkPgaSignature({ ...base, now: now + 299_001 }), 'stale_timestamp', 'outside the window (§9 case 3)')
  assert.equal(checkPgaSignature({ ...base, now: now - 301_000 }), null, 'a timestamp 300 s in the future is inside')
  assert.equal(checkPgaSignature({ ...base, now: now - 301_001 }), 'stale_timestamp', 'and 300.001 s in the future is not')
  assert.equal(checkPgaSignature({ ...base, headerKey: 'st_other' }), 'wrong_key')
  assert.equal(checkPgaSignature({ ...base, headerTimestamp: undefined }), 'missing_headers')
  assert.equal(checkPgaSignature({ ...base, headerTimestamp: '2026-12-05T10:00:00Z' }), 'bad_timestamp')
  assert.equal(checkPgaSignature({ ...base, headerSignature: 'zz' }), 'bad_signature')
  assert.equal(checkPgaSignature({ ...base, secret: 'other-secret' }), 'bad_signature')
})

test('amounts: decimal strings to minor units and back, never floating point', () => {
  assert.equal(pgaAmountToCents('10.25'), 1025)
  assert.equal(pgaAmountToCents('0'), 0)
  assert.equal(pgaAmountToCents('0.1'), 10)
  assert.equal(pgaAmountToCents('1.500'), 150, 'trailing zeros are fine')
  assert.equal(pgaAmountToCents('1.005'), null, 'a third decimal digit would not fit numeric(18,2)')
  assert.equal(pgaAmountToCents('-1.00'), null)
  assert.equal(pgaAmountToCents('1e3'), null)
  assert.equal(pgaAmountToCents(' 2.50 '), 250)
  assert.equal(pgaAmountToCents(''), null)
  assert.equal(pgaAmountToCents(null), null)
  assert.equal(pgaAmountToCents({}), null)
  assert.equal(pgaAmountToCents('99999999999.99'), 9999999999999)
  assert.equal(centsToPgaAmount(10520), '105.20')
  assert.equal(centsToPgaAmount(0), '0.00')
  assert.equal(centsToPgaAmount(-5), '-0.05')
  assert.equal(centsToPgaAmount(-12345), '-123.45')
  assert.equal(centsToPgaAmount(7), '0.07')
})

const config = { baseUrl: 'https://pga.invalid/v1/', keyId: KEY, secret: SECRET, siteId: 'site-1' }

test('pgaPost signs the exact bytes it sends, adds siteId, and reads the business code', async () => {
  let seen: { url: string; headers: Record<string, string>; body: string } | null = null
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen = { url, headers: init.headers as Record<string, string>, body: String(init.body) }
    return new Response(JSON.stringify({ code: 'OK', launchType: 'url', gameUrl: 'https://g', sessionId: 's1' }), { status: 200 })
  }) as unknown as typeof fetch
  const result = await pgaPost(config, '/launch', { playerId: '7', gameCode: 'bt_5PK' }, { fetchImpl })
  assert.equal(result.kind, 'answer')
  assert.equal(seen!.url, 'https://pga.invalid/v1/launch')
  assert.deepEqual(JSON.parse(seen!.body), { siteId: 'site-1', playerId: '7', gameCode: 'bt_5PK' })
  assert.equal(seen!.headers['X-Agg-Key'], KEY)
  assert.equal(seen!.headers['X-Agg-Signature'], pgaSign(SECRET, seen!.headers['X-Agg-Timestamp'], seen!.body))
})

test('pgaPost with trace prints the request and the answer under one id, and never the secret or a whole signature', async (t) => {
  const lines: string[] = []
  t.mock.method(console, 'log', (...args: unknown[]) => { lines.push(args.map(String).join(' ')) })
  const gameUrl = 'https://games.example/play?token=' + 'z'.repeat(40) + '&lang=en'
  const fetchImpl = (async () => new Response(JSON.stringify({ code: 'OK', launchType: 'url', gameUrl, sessionId: 'sess-1', traceId: 'tr-9' }), { status: 200 })) as typeof fetch
  const traced = { baseUrl: 'https://operator.example/v1', keyId: KEY, secret: SECRET, siteId: 'site-1', trace: true }
  const result = await pgaPost(traced, 'launch', { playerId: '7', gameCode: 'bt_5PK' }, { fetchImpl })
  assert.equal(result.kind, 'answer')
  assert.equal(lines.length, 2)
  assert.match(lines[0]!, /^\[PGA OUT\] request \{/)
  assert.match(lines[1]!, /^\[PGA OUT\] response \{/)
  const request = JSON.parse(lines[0]!.replace('[PGA OUT] request ', ''))
  const response = JSON.parse(lines[1]!.replace('[PGA OUT] response ', ''))
  assert.equal(request.id, response.id, 'the two lines pair up')
  assert.equal(request.method, 'POST')
  assert.equal(request.url, 'https://operator.example/v1/launch')
  assert.deepEqual(request.body, { siteId: 'site-1', playerId: '7', gameCode: 'bt_5PK' })
  assert.match(request.headers['x-agg-signature'], /^[0-9a-f]{4}\*\*\*\(64\)$/)
  assert.match(request.headers['x-agg-timestamp'], /^\d{13}$/)
  assert.equal(response.status, 200)
  assert.equal(typeof response.ms, 'number')
  assert.equal(response.body.code, 'OK')
  assert.equal(response.body.sessionId, 'sess-1')
  assert.equal(response.body.gameUrl, 'https://games.example/play?token=zzzz***(40)&lang=en', 'the session token is not printed')
  const all = lines.join('\n')
  assert.equal(all.includes(SECRET), false, 'the secret is never printed')
  assert.equal(all.includes(KEY), false, 'the key id is shortened')
  assert.equal(/[0-9a-f]{64}/.test(all), false, 'no whole signature')
})

test('pgaPost trace also prints a failure (HTTP error text, timeout); without trace it prints nothing', async (t) => {
  const lines: string[] = []
  t.mock.method(console, 'log', (...args: unknown[]) => { lines.push(args.map(String).join(' ')) })
  const base = { baseUrl: 'https://operator.example/v1', keyId: KEY, secret: SECRET, siteId: 'site-1' }
  const bad = (async () => new Response('<html>bad gateway</html>', { status: 502 })) as typeof fetch
  assert.equal((await pgaPost({ ...base, trace: true }, 'launch', {}, { fetchImpl: bad })).kind, 'failure')
  assert.match(lines[1]!, /^\[PGA OUT\] response \{.*"status":502.*"body":"<html>bad gateway<\/html>"/)
  const down = (async () => { throw new Error('connect ECONNREFUSED') }) as typeof fetch
  await pgaPost({ ...base, trace: true }, 'launch', {}, { fetchImpl: down })
  assert.match(lines[3]!, /^\[PGA OUT\] response \{.*"error":"connect ECONNREFUSED"/)
  assert.equal(lines.length, 4)

  // Unset trace follows PGA_LOG, off without it (the scripts' --json output must stay clean).
  const saved = process.env.PGA_LOG
  try {
    delete process.env.PGA_LOG
    await pgaPost(base, 'launch', {}, { fetchImpl: bad })
    await pgaPost({ ...base, trace: false }, 'launch', {}, { fetchImpl: bad })
    assert.equal(lines.length, 4)
    process.env.PGA_LOG = '1'
    await pgaPost(base, 'launch', {}, { fetchImpl: bad })
    assert.equal(lines.length, 6)
    await pgaPost({ ...base, trace: false }, 'launch', {}, { fetchImpl: bad })
    assert.equal(lines.length, 6, 'an explicit false wins over PGA_LOG')
  } finally {
    if (saved === undefined) delete process.env.PGA_LOG
    else process.env.PGA_LOG = saved
  }
})

test('pgaPost: a non-200, an unreadable body or a network failure is a failure (outcome unknown)', async () => {
  const answer = (status: number, text: string) => (async () => new Response(text, { status })) as unknown as typeof fetch
  assert.equal((await pgaPost(config, 'launch', {}, { fetchImpl: answer(502, 'bad gateway') })).kind, 'failure')
  assert.equal((await pgaPost(config, 'launch', {}, { fetchImpl: answer(200, '<html>') })).kind, 'failure')
  assert.equal((await pgaPost(config, 'launch', {}, { fetchImpl: answer(200, '{"no":"code"}') })).kind, 'failure')
  const thrown = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
  const r = await pgaPost(config, 'launch', {}, { fetchImpl: thrown })
  assert.equal(r.kind, 'failure')
  const error = (await pgaPost(config, 'launch', {}, { fetchImpl: answer(200, '{"code":"GAME_NOT_FOUND","traceId":"tr_1"}') }))
  assert.equal(error.kind, 'answer')
  assert.equal(error.kind === 'answer' && error.body.code, 'GAME_NOT_FOUND')
})

test('pgaListAll follows nextCursor with the same filters and stops on null', async () => {
  const bodies: Array<Record<string, unknown>> = []
  const pages = [
    { code: 'OK', rows: [{ gameCode: 'a' }, { gameCode: 'b' }], nextCursor: 'c1' },
    { code: 'OK', rows: [{ gameCode: 'c' }], nextCursor: null },
  ]
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)))
    return new Response(JSON.stringify(pages[bodies.length - 1]), { status: 200 })
  }) as unknown as typeof fetch
  const rows = await pgaListAll(config, 'games', { providerId: 'jili' }, { fetchImpl })
  assert.deepEqual(rows.map((r) => r.gameCode), ['a', 'b', 'c'])
  assert.equal(bodies[0].cursor, undefined)
  assert.equal(bodies[1].cursor, 'c1')
  assert.equal(bodies[1].providerId, 'jili')
  assert.equal(bodies[0].limit, bodies[1].limit)
  assert.equal(bodies[0].limit, PGA_PAGE_LIMIT_MAX, '§3: the page size never asks for more than 1000 rows')
  assert.equal(PGA_PAGE_LIMIT_MAX, 1000)
})

test('signed amounts: a ROLLBACK row may carry a negative net change', () => {
  assert.equal(pgaSignedAmountToCents('-10.25'), -1025)
  assert.equal(pgaSignedAmountToCents(' -0.50 '), -50)
  assert.equal(pgaSignedAmountToCents('10.25'), 1025)
  assert.equal(pgaSignedAmountToCents('0'), 0)
  assert.equal(pgaSignedAmountToCents(-3.5), -350)
  assert.equal(pgaSignedAmountToCents('--1'), null)
  assert.equal(pgaSignedAmountToCents('-1.005'), null)
  assert.equal(pgaSignedAmountToCents('abc'), null)
})

test('pgaTerminateSession / pgaSetPlayerStatus: path, body and outcome', async () => {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = []
  const answering = (body: unknown, status = 200) => (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof fetch

  assert.deepEqual(await pgaTerminateSession(config, 'ses/1', { fetchImpl: answering({ code: 'OK' }) }), { outcome: 'done', code: 'OK' })
  assert.equal(sent[0].url, 'https://pga.invalid/v1/sessions/ses%2F1/terminate', 'the session id is escaped into the path')
  assert.deepEqual(sent[0].body, { siteId: 'site-1' }, '§3.7: an empty body (plus our siteId)')
  assert.deepEqual(await pgaTerminateSession(config, 's2', { fetchImpl: answering({ code: 'NOT_FOUND', traceId: 'tr_9' }) }), { outcome: 'absent', code: 'NOT_FOUND', traceId: 'tr_9' })
  assert.equal((await pgaTerminateSession(config, 's3', { fetchImpl: answering('busy', 503) })).outcome, 'failed')

  sent.length = 0
  assert.deepEqual(await pgaSetPlayerStatus(config, '42', 'BLOCKED', { fetchImpl: answering({ code: 'OK', terminatedSessions: 2 }) }), { outcome: 'done', code: 'OK', terminatedSessions: 2 })
  assert.equal(sent[0].url, 'https://pga.invalid/v1/players/status')
  assert.deepEqual(sent[0].body, { siteId: 'site-1', playerId: '42', status: 'BLOCKED' })
  assert.equal((await pgaSetPlayerStatus(config, '43', 'ACTIVE', { fetchImpl: answering({ code: 'PLAYER_NOT_FOUND' }) })).outcome, 'absent')
  assert.equal((await pgaSetPlayerStatus(config, '44', 'ACTIVE', { fetchImpl: answering({ code: 'INVALID_SIGNATURE' }) })).outcome, 'refused')
})

test('pgaListAll refuses a non-OK answer and a repeated cursor', async () => {
  const fixed = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch
  await assert.rejects(pgaListAll(config, 'games', {}, { fetchImpl: fixed({ code: 'IP_NOT_ALLOWED', ip: '1.2.3.4' }) }), /IP_NOT_ALLOWED.*1\.2\.3\.4/)
  await assert.rejects(pgaListAll(config, 'games', {}, { fetchImpl: fixed({ code: 'OK', rows: [], nextCursor: 'same' }) }), /same cursor/)
})
