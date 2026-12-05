import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { pgaSign } from '@shared/casino/pgaApi.js'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'

// PGA /launch (guide §3.1) against the isolated QA database with PGA's HTTP answer mocked: the
// session row is written before the call, the request is signed and carries no personal data, and
// every PGA refusal becomes a player-safe message.
const guard = isolateDatabase()
const KEY = 'st_isolated_launch_key'
const SECRET = 'isolated-launch-secret'
Object.assign(process.env, { PGA_API_BASE_URL: 'https://pga.invalid/v1', PGA_SITE_ID: 'site-launch-qa', PGA_API_KEY: KEY, PGA_API_SECRET: SECRET, PGA_COUNTRY: 'IN', PGA_TEST_PLAYERS: '' })
const { db, pool } = await import('../../db/client.js')
const launch = await import('./pgaCasinoLaunchService.js')
test.before(() => guard(pool)); test.after(() => pool.end()); test.afterEach(() => mock.restoreAll())

async function setup(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  const [api] = await tx.insert(t.casinoApiProviders).values({ key: 'pgacasino', name: 'Isolated PGA launch QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Isolated PGA launch QA' } }).returning()
  const code = 'jili_' + randomUUID().slice(0, 8), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'PGA launch QA vendor', slug: 'pga-' + code }).returning()
  const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: api.id, vendorId: vendor.id, mainCategory: 'slots', externalId: 'pga_' + code, slug: code, name: 'PGA launch QA game' }).returning()
  routeDbToTransaction(mock, db, tx)
  const sessions = async () => tx.select().from(t.pgaSessions).where(eq(t.pgaSessions.userId, player.id))
  return { ...f, player, code, game, sessions }
}

/** Mock PGA's /launch: records each request and answers with `reply` (or fails the request). */
function mockPga(reply: Record<string, unknown> | 'network-error' | { status: number }) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: any; raw: string }> = []
  mock.method(globalThis, 'fetch', async (url: string, init: any) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body), raw: init.body })
    if (reply === 'network-error') throw new Error('connect ECONNREFUSED')
    if ('status' in reply && typeof reply.status === 'number') return new Response('bad gateway', { status: reply.status })
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  return calls
}

test('a launch writes the session first, sends a signed non-PII request and attaches PGA\'s sessionId', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const calls = mockPga({ code: 'OK', launchType: 'url', gameUrl: 'https://games.example/play?t=abc', sessionId: 'pga-session-1', traceId: 'tr' })
    const result = await launch.getPgaCasinoRedirectUrl({ userId: f.player.id, tenant: f.tenant, gameId: 'pga_' + f.code, username: 'ravi99', userAgent: 'Mozilla/5.0 (iPhone)', clientIp: '203.0.113.7, 10.0.0.1' })
    assert.deepEqual(result, { redirectUrl: 'https://games.example/play?t=abc' })
    assert.equal(calls.length, 1)
    const call = calls[0]!
    assert.equal(call.url, 'https://pga.invalid/v1/launch')
    assert.deepEqual(call.body, {
      siteId: 'site-launch-qa', playerId: String(f.player.id), currency: 'INR', gameCode: f.code, language: 'en', country: 'IN',
      device: 'mobile', demo: false, playerIp: '203.0.113.7', lobbyUrl: `https://${f.tenant}.invalid/`, displayName: 'ravi99',
    })
    assert.equal(call.headers['X-Agg-Key'], KEY)
    assert.equal(call.headers['X-Agg-Signature'], pgaSign(SECRET, call.headers['X-Agg-Timestamp']!, call.raw), 'signed over the exact bytes sent')
    const [session] = await f.sessions()
    assert.equal(session.sessionId, 'pga-session-1'); assert.equal(session.walletType, 'cash'); assert.equal(session.gameId, f.game.id); assert.equal(session.gameCode, f.code)
    mock.restoreAll()
  })
})

test('a phone-number username, a private IP and an unknown wallet header are not sent', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const calls = mockPga({ code: 'OK', launchType: 'url', gameUrl: 'https://games.example/x', sessionId: 's2' })
    await launch.getPgaCasinoRedirectUrl({ userId: f.player.id, tenant: f.tenant, gameId: 'pga_' + f.code, username: '9876543210', clientIp: '192.168.1.5' })
    assert.equal('displayName' in calls[0]!.body, false)
    assert.equal('playerIp' in calls[0]!.body, false)
    assert.equal(calls[0]!.body.device, 'desktop')
    mock.restoreAll()
  })
})

test('PGA refusals and failures become player-safe errors; the session row stays without a sessionId', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const cases: Array<[Parameters<typeof mockPga>[0], RegExp]> = [
      [{ code: 'GAME_NOT_FOUND', message: 'no such game' }, /Game not found/],
      [{ code: 'MAINTENANCE', maintenance: { scope: 'provider' } }, /maintenance/],
      [{ code: 'IP_NOT_ALLOWED', ip: '198.51.100.1' }, /temporarily unavailable/],
      [{ code: 'OPERATOR_API_ERROR', message: '{"code":"RETRYABLE_ERROR"}' }, /could not be started/],
      [{ code: 'OK', launchType: 'sdk', sdkConfig: {}, sessionId: 'sdk-1' }, /temporarily unavailable/],
      ['network-error', /could not be started/],
      [{ status: 502 }, /could not be started/],
    ]
    for (const [reply, message] of cases) {
      mock.restoreAll(); routeDbToTransaction(mock, db, tx); mockPga(reply)
      await assert.rejects(
        launch.getPgaCasinoRedirectUrl({ userId: f.player.id, tenant: f.tenant, gameId: 'pga_' + f.code }),
        (err: any) => err instanceof launch.PgaLaunchError && message.test(err.message),
        JSON.stringify(reply),
      )
    }
    const rows = await f.sessions()
    assert.equal(rows.length, cases.length); assert.ok(rows.every((r: any) => r.sessionId === null))
    mock.restoreAll()
  })
})

/** Mock PGA answering each request in turn from `replies` by path. */
function mockPgaByPath(replies: Record<string, Array<Record<string, unknown>>>) {
  const calls: Array<{ path: string; body: any }> = []
  mock.method(globalThis, 'fetch', async (url: string, init: any) => {
    const path = String(url).replace('https://pga.invalid/v1/', '')
    calls.push({ path, body: JSON.parse(init.body) })
    const next = replies[path]?.shift()
    if (!next) throw new Error(`unexpected call to ${path}`)
    return new Response(JSON.stringify(next), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  return calls
}

test('PLAYER_BLOCKED for a player GW lets play: restored at PGA (ACTIVE) and launched once more', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const calls = mockPgaByPath({
      launch: [{ code: 'PLAYER_BLOCKED', traceId: 'tr-1' }, { code: 'OK', launchType: 'url', gameUrl: 'https://games.example/back', sessionId: 'pga-back' }],
      'players/status': [{ code: 'OK', status: 'ACTIVE', terminatedSessions: 0 }],
    })
    const result = await launch.getPgaCasinoRedirectUrl({ userId: f.player.id, tenant: f.tenant, gameId: 'pga_' + f.code })
    assert.deepEqual(result, { redirectUrl: 'https://games.example/back' })
    assert.deepEqual(calls.map((c) => c.path), ['launch', 'players/status', 'launch'])
    assert.deepEqual(calls[1]!.body, { siteId: 'site-launch-qa', playerId: String(f.player.id), status: 'ACTIVE' })
    assert.deepEqual(calls[2]!.body, calls[0]!.body, 'the retry is the same launch')
    const rows = await f.sessions()
    assert.equal(rows.length, 1, 'one launch row'); assert.equal(rows[0].sessionId, 'pga-back')
    mock.restoreAll()
  })
})

test('PLAYER_BLOCKED that cannot be restored, or comes back again, is refused without a loop', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const play = () => launch.getPgaCasinoRedirectUrl({ userId: f.player.id, tenant: f.tenant, gameId: 'pga_' + f.code })
    let calls = mockPgaByPath({ launch: [{ code: 'PLAYER_BLOCKED' }], 'players/status': [{ code: 'INVALID_SIGNATURE' }] })
    await assert.rejects(play(), /contact support/)
    assert.deepEqual(calls.map((c) => c.path), ['launch', 'players/status'])

    mock.restoreAll(); routeDbToTransaction(mock, db, tx)
    calls = mockPgaByPath({ launch: [{ code: 'PLAYER_BLOCKED' }, { code: 'PLAYER_BLOCKED' }], 'players/status': [{ code: 'OK', status: 'ACTIVE' }] })
    await assert.rejects(play(), /contact support/)
    assert.deepEqual(calls.map((c) => c.path), ['launch', 'players/status', 'launch'], 'one retry only')
    mock.restoreAll()
  })
})

test('the account, unknown game and another provider\'s game are refused before PGA is called', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const calls = mockPga({ code: 'OK', launchType: 'url', gameUrl: 'https://games.example/x', sessionId: 's' })
    await assert.rejects(launch.getPgaCasinoRedirectUrl({ userId: f.player.id, tenant: f.tenant, gameId: f.code }), /Game not found/, 'the unprefixed code is not a PGA external_id')
    await assert.rejects(launch.getPgaCasinoRedirectUrl({ userId: f.player.id, tenant: f.tenant, gameId: 'pga_missing' }), /Game not found/)
    await f.flags(f.player.id, { casinoBetAllowed: false })
    await assert.rejects(launch.getPgaCasinoRedirectUrl({ userId: f.player.id, tenant: f.tenant, gameId: 'pga_' + f.code }), /not allowed/)
    assert.equal(calls.length, 0)
    assert.equal((await f.sessions()).length, 0)
    mock.restoreAll()
  })
})
