import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import Fastify from 'fastify'
import { pgaSign } from '@shared/casino/pgaApi.js'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'

// The /primeclub HTTP surface over app.inject (guide §2.3, §1.3, checklist §9 cases 2-3): the
// signature over the exact bytes, the ±300 s window, our key and siteId, and "always HTTP 200 with
// a code". Registered next to the GAP routes' root JSON parser, exactly as index.ts does.
const guard = isolateDatabase()
const KEY = 'st_isolated_qa_key'
const SECRET = 'isolated-qa-secret-' + randomUUID()
const SITE = 'site-isolated-qa'
Object.assign(process.env, { PGA_API_BASE_URL: 'https://pga.invalid/v1', PGA_SITE_ID: SITE, PGA_API_KEY: KEY, PGA_API_SECRET: SECRET })
const { db, pool } = await import('../../db/client.js')
const { registerCasinoCallbackRoutes } = await import('./casinoCallbackRoutes.js')
const { registerPgaCallbackRoutes } = await import('./pgaCallbackRoutes.js')
const app = Fastify({ logger: false })
await registerCasinoCallbackRoutes(app)
// A root route on the shared parser: the PGA plugin must not change how other routes parse JSON.
app.post('/probe-root-json', async (request) => ({ bodyType: typeof request.body, rawBodyType: typeof (request as { rawBody?: unknown }).rawBody }))
await registerPgaCallbackRoutes(app)
await app.ready()
test.before(() => guard(pool))
test.after(async () => { await app.close(); await pool.end() })
test.afterEach(() => mock.restoreAll())

async function setup(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  const [api] = await tx.insert(t.casinoApiProviders).values({ key: 'pgacasino', name: 'Isolated PGA HTTP QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Isolated PGA HTTP QA' } }).returning()
  const code = 'qa_' + randomUUID().slice(0, 12), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'PGA HTTP QA vendor', slug: 'pga-' + code }).returning()
  const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: api.id, vendorId: vendor.id, mainCategory: 'slots', externalId: 'pga_' + code, slug: code, name: 'PGA HTTP QA game' }).returning()
  const sessionId = 'sess-' + randomUUID()
  await tx.insert(t.pgaSessions).values({ tenant: f.tenant, userId: player.id, launchRef: randomUUID(), sessionId, walletType: 'cash', gameId: game.id, gameCode: code })
  routeDbToTransaction(mock, db, tx)
  const wallet = async () => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, player.id)))[0]
  return { ...f, player, playerId: String(player.id), code, sessionId, wallet }
}

async function post(path: string, raw: string, opts: { key?: string | null; ts?: string; sign?: string; secret?: string; contentType?: string } = {}) {
  const ts = opts.ts ?? String(Date.now())
  const headers: Record<string, string> = { 'content-type': opts.contentType ?? 'application/json' }
  if (opts.key !== null) headers['x-agg-key'] = opts.key ?? KEY
  headers['x-agg-timestamp'] = ts
  headers['x-agg-signature'] = opts.sign ?? pgaSign(opts.secret ?? SECRET, ts, raw)
  return app.inject({ method: 'POST', url: `/primeclub/${path}`, headers, payload: raw })
}
/**
 * recordCasinoCallbackRejection is fire-and-forget: let it finish while db still routes to the
 * test transaction, or it writes its row to the QA database after the mocks are restored.
 */
async function restoreAfterRecorder() {
  await new Promise((resolve) => setTimeout(resolve, 150))
  mock.restoreAll()
}
function body(response: any) {
  assert.equal(response.statusCode, 200, 'every answer is HTTP 200: ' + response.body)
  assert.match(String(response.headers['content-type']), /application\/json/)
  return response.json()
}

test('a signed /balance answers exactly { code, balance, currency }; the body is verified byte for byte', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    // Odd spacing, key order and an unknown field: verified as sent, never re-serialised (§2.3, §1.3).
    const raw = `{ "traceId":"t-1",  "attempt": 1, "siteId":"${SITE}", "currency":"INR", "playerId":"${f.playerId}", "sessionId":"${f.sessionId}", "gameCode":"${f.code}", "futureField": {"x": [1,2]} }`
    assert.deepEqual(body(await post('balance', raw)), { code: 'OK', balance: '10000.00', currency: 'INR' })
    assert.deepEqual(body(await post('balance', raw, { contentType: 'application/json; charset=utf-8' })), { code: 'OK', balance: '10000.00', currency: 'INR' })
    await restoreAfterRecorder()
  })
})

test('case 2 + 3: tampered body, wrong secret, wrong key, missing headers and a timestamp outside 300 s are INVALID_SIGNATURE', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const raw = JSON.stringify({ txId: '01TAMPER', siteId: SITE, playerId: f.playerId, currency: 'INR', roundId: 'r', roundClosed: false, debit: { amount: '10.00', kind: 'BET' } })
    const ts = String(Date.now())
    const signature = pgaSign(SECRET, ts, raw)
    const tampered = raw.replace('10.00', '99.00')
    const cases = [
      await post('transaction', tampered, { ts, sign: signature }),
      await post('transaction', raw, { secret: 'not-the-secret' }),
      await post('transaction', raw, { key: 'st_someone_else' }),
      await post('transaction', raw, { key: null }),
      await post('transaction', raw, { ts: String(Date.now() - 301_000) }),
      await post('transaction', raw, { ts: String(Date.now() + 301_000) }),
      await post('transaction', raw, { ts: 'yesterday' }),
      await post('transaction', raw, { ts, sign: signature.slice(0, -1) + (signature.endsWith('0') ? '1' : '0') }),
    ]
    for (const response of cases) assert.equal(body(response).code, 'INVALID_SIGNATURE')
    assert.equal(Number((await f.wallet()).cash), 10000, 'nothing was booked')
    // Within the window either way is accepted.
    assert.equal(body(await post('transaction', raw, { ts: String(Date.now() - 290_000) })).code, 'OK')
    await restoreAfterRecorder()
  })
})

test('signed but malformed: not JSON, not an object, a float amount, a missing txId or another siteId are VALIDATION_ERROR', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const tx1 = (over: Record<string, unknown>) => JSON.stringify({ txId: '01MALFORMED', siteId: SITE, playerId: f.playerId, currency: 'INR', roundId: 'r', roundClosed: false, debit: { amount: '10.00', kind: 'BET' }, ...over })
    for (const raw of ['{not json', '[1,2]', '"text"', tx1({ debit: { amount: 10.555, kind: 'BET' } }), tx1({ debit: { amount: '1.234', kind: 'BET' } }), tx1({ txId: undefined }), tx1({ siteId: 'another-site' })]) {
      const answer = body(await post('transaction', raw))
      assert.equal(answer.code, 'VALIDATION_ERROR', raw)
      assert.equal(typeof answer.message, 'string')
    }
    assert.equal(Number((await f.wallet()).cash), 10000)
    // An oversized body is refused by Fastify itself, still as HTTP 200 + a wallet code.
    assert.equal(body(await post('transaction', JSON.stringify({ pad: 'x'.repeat(300 * 1024) }))).code, 'VALIDATION_ERROR')
    await restoreAfterRecorder()
  })
})

test('a signed /transaction and /rollback round trip over HTTP, with replays', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const debit = JSON.stringify({ txId: '01HTTPDEBIT', traceId: 'a', attempt: 1, siteId: SITE, sessionId: f.sessionId, playerId: f.playerId, providerId: 'qa', gameCode: f.code, gameType: 'slots', roundId: 'http-r', roundClosed: false, roundType: 'NORMAL', currency: 'INR', debit: { amount: '100.00', kind: 'BET' }, stats: { validBet: '100.00', validWin: '0.00' }, jackpotBet: null, jackpotWin: null, refTxId: null, replayUrl: null, transactionTime: '2026-12-05T10:00:00.000Z', meta: { anything: true } })
    assert.deepEqual(body(await post('transaction', debit)), { code: 'OK', balance: '9900.00', currency: 'INR' })
    // A retry is a fresh delivery (new traceId and attempt, new signature) of the same txId.
    const retry = debit.replace('"traceId":"a","attempt":1', '"traceId":"b","attempt":2')
    assert.deepEqual(body(await post('transaction', retry)), { code: 'OK', balance: '9900.00', currency: 'INR' })
    const rb = JSON.stringify({ txId: '01HTTPROLLBACK', refTxId: '01HTTPDEBIT', traceId: 'c', attempt: 1, siteId: SITE, playerId: f.playerId, providerId: 'qa', currency: 'INR', reason: 'TIMEOUT', transactionTime: '2026-12-05T10:05:00.000Z' })
    assert.deepEqual(body(await post('rollback', rb)), { code: 'OK', balance: '10000.00', currency: 'INR' })
    assert.deepEqual(body(await post('rollback', rb)), { code: 'OK', balance: '10000.00', currency: 'INR' })
    assert.equal(Number((await f.wallet()).cash), 10000)
    const refusal = body(await post('transaction', JSON.stringify({ txId: '01HTTPBIG', siteId: SITE, playerId: f.playerId, currency: 'INR', roundId: 'big', roundClosed: false, debit: { amount: '50000.00', kind: 'BET' } })))
    assert.equal(refusal.code, 'INSUFFICIENT_FUNDS'); assert.equal(refusal.balance, '10000.00'); assert.equal(refusal.currency, 'INR')
    await restoreAfterRecorder()
  })
})

test('the PGA raw-body parser stays inside its plugin: root routes still get parsed JSON and rawBody', async () => {
  const response = await app.inject({ method: 'POST', url: '/probe-root-json', headers: { 'content-type': 'application/json' }, payload: '{"a":1}' })
  assert.deepEqual(response.json(), { bodyType: 'object', rawBodyType: 'string' })
})
