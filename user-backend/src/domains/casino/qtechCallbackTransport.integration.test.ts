import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import Fastify from 'fastify'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'

// The /qtech HTTP surface over app.inject: Pass-Key, Wallet-Session, status codes and body
// shapes, on the same root JSON parser production uses (registered by the GAP routes).
const guard = isolateDatabase()
const PASS_KEY = 'isolated-qtech-pass-key'
Object.assign(process.env, {
  QT_API_BASE_URL: 'https://qt.invalid', QT_USERNAME: 'isolated', QT_PASSWORD: 'isolated', QT_PASS_KEY: PASS_KEY,
  // The trace is on by default; only the trace test below switches it on, so the other tests stay quiet.
  QT_LOG: '0',
})
const { db, pool } = await import('../../db/client.js')
const { registerCasinoCallbackRoutes } = await import('./casinoCallbackRoutes.js')
const { registerQtechCallbackRoutes } = await import('./qtechCallbackRoutes.js')
const app = Fastify({ logger: false })
await registerCasinoCallbackRoutes(app)
await registerQtechCallbackRoutes(app)
await app.ready()
test.before(() => guard(pool))
test.after(async () => { await app.close(); await pool.end() })
test.afterEach(() => mock.restoreAll())

async function setup(tx: any, type = 'REGULAR') {
  const f = await fixture(tx)
  const owner = type === 'AGENT_CREDIT' ? await f.agent('CREDIT') : undefined
  const player = await f.player(type, owner)
  const [api] = await tx.insert(t.casinoApiProviders).values({ key: 'qtechcasino', name: 'Isolated QTech HTTP QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Isolated QTech HTTP QA' } }).returning()
  const code = 'QT-' + randomUUID(), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'QTech HTTP QA vendor', slug: code }).returning()
  await tx.insert(t.casinoGames).values({ apiProviderId: api.id, vendorId: vendor.id, mainCategory: 'casino', externalId: code, slug: code, name: 'QTech HTTP QA game' })
  const token = randomUUID()
  await tx.insert(t.userCasinoSessions).values({ tenant: f.tenant, userId: player.id, token, providerKey: 'qtechcasino', walletType: 'cash', expiresAt: new Date(Date.now() + 3600000) })
  routeDbToTransaction(mock, db, tx)
  return { ...f, player, playerId: String(player.id), code, token }
}

async function call(method: 'GET' | 'POST', url: string, opts: { passKey?: string | null; session?: string; body?: unknown; raw?: string } = {}) {
  const headers: Record<string, string> = {}
  if (opts.passKey !== null) headers['pass-key'] = opts.passKey ?? PASS_KEY
  if (opts.session) headers['wallet-session'] = opts.session
  if (method === 'POST') headers['content-type'] = 'application/json'
  const response = await app.inject({ method, url, headers, ...(method === 'POST' ? { payload: opts.raw ?? JSON.stringify(opts.body ?? {}) } : {}) })
  return response
}
function json(response: any, status: number) {
  assert.equal(response.statusCode, status, response.body)
  assert.match(String(response.headers['content-type']), /application\/json/)
  return response.json()
}
function error(response: any, status: number, code: string) {
  const body = json(response, status)
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'], response.body)
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
}

const debitBody = (f: any, txnId: string, amount: number, extra: Record<string, unknown> = {}) => ({
  txnType: 'DEBIT', txnId, playerId: f.playerId, roundId: 'round-' + txnId, amount, currency: 'INR', gameId: f.code, completed: 'false',
  device: 'MOBILE', clientType: 'HTML5', category: 'CASINO/SLOT/5REEL', created: '2026-12-02T10:00:00', clientRoundId: 'c-' + txnId, ...extra,
})

test('a missing or wrong Pass-Key is 401 LOGIN_FAILED on every endpoint, before anything else', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const endpoints: Array<['GET' | 'POST', string, unknown]> = [
      ['GET', `/qtech/accounts/${f.playerId}/session?gameId=${f.code}`, undefined],
      ['GET', `/qtech/accounts/${f.playerId}/balance`, undefined],
      ['POST', '/qtech/transactions', debitBody(f, 'x', 1)],
      ['POST', '/qtech/transactions/rollback', { betId: 'x', txnId: 'r', playerId: f.playerId, roundId: 'round-x', amount: 1, currency: 'INR' }],
      ['POST', '/qtech/bonus/rewards', { rewardType: 'T', rewardTitle: 'Cup', txnId: 'r', playerId: f.playerId, amount: 1, currency: 'INR' }],
      ['POST', '/qtech/bonus/status', { bonusId: '1', playerId: f.playerId, status: 'COMPLETED' }],
    ]
    for (const [method, url, body] of endpoints) {
      // (Node trims header whitespace on the wire, so a padded key is not a distinct case.)
      for (const passKey of [null, '', 'wrong', PASS_KEY + 'x', PASS_KEY.slice(1), PASS_KEY.toUpperCase()]) {
        const response = await call(method, url, { passKey, session: f.token, body })
        error(response, 401, 'LOGIN_FAILED')
        assert.equal(response.json().message, 'The given pass-key is incorrect.')
      }
    }
    const [wallet] = await tx.select().from(t.wallets).where(eq(t.wallets.userId, f.player.id))
    assert.equal(Number(wallet.cash), 10000)
    assert.equal((await tx.select().from(t.casinoBets).where(eq(t.casinoBets.userId, f.player.id))).length, 0)
    mock.restoreAll()
  })
})

test('verify session and balance: Wallet-Session handling and 200 shapes', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const sessionUrl = `/qtech/accounts/${f.playerId}/session?gameId=${f.code}`
    assert.deepEqual(json(await call('GET', sessionUrl, { session: f.token }), 200), { balance: 10000, currency: 'INR' })
    error(await call('GET', sessionUrl), 400, 'INVALID_TOKEN')
    error(await call('GET', sessionUrl, { session: 'not-a-session' }), 400, 'INVALID_TOKEN')
    error(await call('GET', `/qtech/accounts/${f.player.id + 1}/session?gameId=${f.code}`, { session: f.token }), 400, 'INVALID_TOKEN')
    await f.flags(f.player.id, { casinoBetAllowed: false })
    error(await call('GET', sessionUrl, { session: f.token }), 403, 'ACCOUNT_BLOCKED')

    // Balance works with no session, an unknown one, and for a blocked player (manual 3.2).
    assert.deepEqual(json(await call('GET', `/qtech/accounts/${f.playerId}/balance?gameId=${f.code}`, { session: f.token }), 200), { balance: 10000, currency: 'INR' })
    assert.deepEqual(json(await call('GET', `/qtech/accounts/${f.playerId}/balance`), 200), { balance: 10000, currency: 'INR' })
    assert.deepEqual(json(await call('GET', `/qtech/accounts/${f.playerId}/balance`, { session: 'expired-or-unknown' }), 200), { balance: 10000, currency: 'INR' })
    error(await call('GET', '/qtech/accounts/not-a-player/balance'), 400, 'REQUEST_DECLINED')
    mock.restoreAll()
  })
})

test('withdrawal, deposit, rollback, rewards and promotion status over HTTP', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    // A withdrawal needs the wallet session.
    error(await call('POST', '/qtech/transactions', { body: debitBody(f, 'a', 100) }), 400, 'INVALID_TOKEN')
    error(await call('POST', '/qtech/transactions', { session: 'unknown', body: debitBody(f, 'a', 100) }), 400, 'INVALID_TOKEN')

    const debit = json(await call('POST', '/qtech/transactions', { session: f.token, body: debitBody(f, 'a', 100, { futureField: 'ignored' }) }), 201)
    assert.deepEqual(Object.keys(debit).sort(), ['balance', 'currency', 'referenceId'])
    assert.equal(debit.balance, 9900); assert.equal(typeof debit.referenceId, 'string')
    const replay = json(await call('POST', '/qtech/transactions', { session: f.token, body: debitBody(f, 'a', 100) }), 201)
    assert.deepEqual(replay, debit, 'an immediate retry returns the original response')

    error(await call('POST', '/qtech/transactions', { session: f.token, body: debitBody(f, 'big', 1_000_000) }), 400, 'INSUFFICIENT_FUNDS')
    error(await call('POST', '/qtech/transactions', { session: f.token, body: debitBody(f, 'usd', 1, { currency: 'USD' }) }), 400, 'REQUEST_DECLINED')
    error(await call('POST', '/qtech/transactions', { session: f.token, body: { ...debitBody(f, 'bad', 1), amount: '1junk' } }), 400, 'REQUEST_DECLINED')
    error(await call('POST', '/qtech/transactions', { session: f.token, body: { ...debitBody(f, 'bad', 1), completed: undefined } }), 400, 'REQUEST_DECLINED')
    error(await call('POST', '/qtech/transactions', { session: f.token, raw: '{"txnType":' }), 400, 'REQUEST_DECLINED')

    // A deposit works with an expired or missing session (manual 3.4).
    const creditBody = { txnType: 'CREDIT', txnId: 'win-a', betId: 'a', playerId: f.playerId, roundId: 'round-a', amount: 250.5, currency: 'INR', gameId: f.code, completed: 'true', clientRoundId: 'c-a' }
    const credit = json(await call('POST', '/qtech/transactions', { body: creditBody }), 201)
    assert.deepEqual(credit, { balance: 10150.5, currency: 'INR', referenceId: debit.referenceId })
    assert.deepEqual(json(await call('POST', '/qtech/transactions', { session: 'expired-session', body: creditBody }), 201), credit)
    error(await call('POST', '/qtech/transactions', { body: { ...creditBody, txnId: 'stray', roundId: 'no-bet-round' } }), 400, 'REQUEST_DECLINED')

    // Rollback: found, replayed, unknown.
    json(await call('POST', '/qtech/transactions', { session: f.token, body: debitBody(f, 'b', 40) }), 201)
    const rollbackBody = { betId: 'b', txnId: 'rb-b', playerId: f.playerId, roundId: 'round-b', amount: 40, currency: 'INR', gameId: f.code, completed: 'true' }
    const rolled = json(await call('POST', '/qtech/transactions/rollback', { body: rollbackBody }), 200)
    assert.equal(rolled.balance, 10150.5); assert.equal(typeof rolled.referenceId, 'string')
    assert.deepEqual(json(await call('POST', '/qtech/transactions/rollback', { session: f.token, body: rollbackBody }), 200), rolled)
    const missing = json(await call('POST', '/qtech/transactions/rollback', { body: { ...rollbackBody, betId: 'never', txnId: 'rb-never' } }), 200)
    assert.deepEqual(missing, { balance: 10150.5, currency: 'INR' })

    // Rewards: 201 with the reward txnId as reference; a missing required field is declined.
    const rewardBody = { rewardType: 'TOURNAMENT_REWARD', rewardTitle: 'Thunderkick Championship', txnId: 'reward-1', playerId: f.playerId, amount: 12.25, currency: 'INR', created: '2026-12-02T20:34:59.703+08:00[Asia/Shanghai]' }
    const reward = json(await call('POST', '/qtech/bonus/rewards', { body: rewardBody }), 201)
    assert.deepEqual(reward, { balance: 10162.75, currency: 'INR', referenceId: 'reward-1' })
    assert.deepEqual(json(await call('POST', '/qtech/bonus/rewards', { body: rewardBody }), 201), reward)
    const { rewardType: _omit, ...noType } = rewardBody
    error(await call('POST', '/qtech/bonus/rewards', { body: { ...noType, txnId: 'reward-2' } }), 400, 'REQUEST_DECLINED')

    // Promotion status is informational: 204 with no body.
    const status = await call('POST', '/qtech/bonus/status', { body: { bonusId: '9', playerId: f.playerId, status: 'COMPLETED', anything: [1] } })
    assert.equal(status.statusCode, 204); assert.equal(status.body, '')

    const [wallet] = await tx.select().from(t.wallets).where(eq(t.wallets.userId, f.player.id))
    assert.equal(Number(wallet.cash), 10162.75)
    mock.restoreAll()
  })
})

test('a blocked player gets 403 ACCOUNT_BLOCKED on a new withdrawal, and is still paid', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'AGENT_CREDIT')
    json(await call('POST', '/qtech/transactions', { session: f.token, body: debitBody(f, 'open', 100) }), 201)
    await f.flags(f.player.id, { status: 'suspended' })
    error(await call('POST', '/qtech/transactions', { session: f.token, body: debitBody(f, 'new', 10) }), 403, 'ACCOUNT_BLOCKED')
    const paid = json(await call('POST', '/qtech/transactions', { body: { txnType: 'CREDIT', txnId: 'win-open', betId: 'open', playerId: f.playerId, roundId: 'round-open', amount: 300, currency: 'INR', gameId: f.code, completed: 'true' } }), 201)
    assert.equal(paid.balance, 10200)
    mock.restoreAll()
  })
})

test('QTech not configured: 500 UNKNOWN_ERROR', async () => {
  const saved = process.env.QT_PASS_KEY
  delete process.env.QT_PASS_KEY
  try {
    error(await call('GET', '/qtech/accounts/1/balance'), 500, 'UNKNOWN_ERROR')
    error(await call('POST', '/qtech/transactions', { body: {} }), 500, 'UNKNOWN_ERROR')
  } finally {
    process.env.QT_PASS_KEY = saved
  }
})

/** Capture console.log while `run` runs; returns the [QT IN] lines as { kind, fields }. */
async function captureTrace(run: () => Promise<void>): Promise<Array<{ kind: string; fields: Record<string, any>; line: string }>> {
  const lines: string[] = []
  const original = console.log
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')) }
  process.env.QT_LOG = '1'
  try {
    await run()
  } finally {
    console.log = original
    process.env.QT_LOG = '0'
  }
  return lines.filter((line) => line.startsWith('[QT IN] ')).map((line) => {
    const [, kind, json] = /^\[QT IN\] (request|response) (.*)$/.exec(line)!
    return { kind, fields: JSON.parse(json), line }
  })
}

test('trace: one request and one response line per callback, no Pass-Key, and a refused session says what the token is', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const expired = randomUUID()
    await tx.insert(t.userCasinoSessions).values({ tenant: f.tenant, userId: f.player.id, token: expired, providerKey: 'qtechcasino', walletType: 'cash', expiresAt: new Date(Date.now() - 60000) })
    const sessionUrl = `/qtech/accounts/${f.playerId}/session?gameId=${f.code}`
    const lines = await captureTrace(async () => {
      json(await call('GET', sessionUrl, { session: f.token }), 200)
      error(await call('GET', sessionUrl, { passKey: 'wrong-key-123', session: f.token }), 401, 'LOGIN_FAILED')
      error(await call('GET', sessionUrl, { session: 'not-a-session' }), 400, 'INVALID_TOKEN')
      error(await call('GET', `/qtech/accounts/${f.player.id + 1}/session?gameId=${f.code}`, { session: f.token }), 400, 'INVALID_TOKEN')
      error(await call('GET', sessionUrl, { session: expired }), 400, 'INVALID_TOKEN')
      error(await call('POST', '/qtech/transactions', { session: f.token, raw: '{"txnType":' }), 400, 'REQUEST_DECLINED')
    })
    assert.equal(lines.length, 12, lines.map((l) => l.line).join('\n'))
    for (let i = 0; i < 12; i += 2) {
      assert.equal(lines[i].kind, 'request', lines[i].line)
      assert.equal(lines[i + 1].kind, 'response', lines[i + 1].line)
      assert.equal(lines[i].fields.id, lines[i + 1].fields.id, 'a request and its response share an id')
    }
    const all = lines.map((l) => l.line).join('\n')
    for (const secret of [PASS_KEY, 'wrong-key-123', f.token, expired]) assert.equal(all.includes(secret), false, `${secret} leaked:\n${all}`)

    const [ok, okRes, refused, refusedRes, unknownReq, unknown, , otherPlayer, , expiredRes, malformed, malformedRes] = lines
    assert.equal(ok.fields.endpoint, 'session'); assert.equal(ok.fields.auth, 'ok')
    assert.equal(ok.fields.walletSession, `${f.token.slice(0, 4)}***(36)`, 'the session prints short, the same form the launch line uses')
    assert.equal(okRes.fields.status, 200); assert.deepEqual(okRes.fields.body, { balance: 10000, currency: 'INR' })
    assert.equal(okRes.fields.session, undefined, 'no lookup when the session was accepted')

    assert.equal(refused.fields.auth, 'wrong pass-key'); assert.equal(refused.fields.keyLen, 13)
    assert.match(refused.fields.keyFp, /^[0-9a-f]{8}$/); assert.notEqual(refused.fields.keyFp, refused.fields.expectedFp)
    assert.equal(refused.fields.body, undefined, 'a refused request prints no body')
    assert.equal(refusedRes.fields.status, 401)

    assert.equal(unknownReq.fields.walletSession, 'not-***(13)')
    assert.deepEqual(unknown.fields.session, { found: false })
    assert.equal(otherPlayer.fields.session.found, true)
    assert.equal(otherPlayer.fields.session.userId, f.player.id, 'the token belongs to another player than the URL names')
    assert.equal(otherPlayer.fields.session.provider, 'qtechcasino')
    assert.equal(expiredRes.fields.session.expired, true)

    assert.match(malformed.fields.refusedBy, /^HTTP 400/)
    assert.equal(malformedRes.fields.body.code, 'REQUEST_DECLINED')
    mock.restoreAll()
  })
})
