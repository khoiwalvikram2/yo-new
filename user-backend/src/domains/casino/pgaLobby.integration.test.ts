import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'

// The player lobby with PGA games (isolated QA database, rolled back): the real list queries hide
// every PGA game and vendor while PGA is off for the whitelabel (its default), and show them once
// an admin enables it, with the prefixed id the launch resolver expects.
const guard = isolateDatabase()
// Fake keys: the PGA HTTP answer is mocked below, and nothing may reach the real staging site.
Object.assign(process.env, { PGA_API_BASE_URL: 'https://pga.invalid/v1', PGA_SITE_ID: 'site-lobby-qa', PGA_API_KEY: 'st_lobby_qa', PGA_API_SECRET: 'lobby-qa-secret' })
const { db, pool } = await import('../../db/client.js')
const lobby = await import('../../repos/userAppRepo.js')
const { userAppQueryResolvers } = await import('../userApp/resolvers/queries.js')
const { syncPgaCatalogue } = await import('@shared/casino/pgaCatalogueSync.js')
const { mapPgaGame, readPgaProviders } = await import('@shared/casino/pgaCatalogue.js')
test.before(() => guard(pool)); test.after(() => pool.end()); test.afterEach(() => mock.restoreAll())

test('PGA games and vendors stay out of the lobby until the whitelabel enables PGA', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const tag = 'Pgalobbyqa' + randomUUID().slice(0, 6)
    const providerNames = readPgaProviders([{ providerId: 'jili', name: 'JILI' }])
    const row = mapPgaGame({
      gameCode: `jili_${tag}`, name: `${tag} Gems`, providerId: 'jili', gameType: 'slots', devices: ['desktop', 'mobile'],
      currencies: ['INR'], countryBlocks: [], thumbnailUrl: 'https://img.invalid/x.png', rtp: '97.00', releaseAt: null,
    }, providerNames, { currency: 'INR', country: 'IN' })
    if ('error' in row || 'skip' in row) throw new Error(JSON.stringify(row))
    const sync = await syncPgaCatalogue(tx, [row])
    assert.ok(sync.switchedOff.includes(f.tenant), 'the sync switched PGA off for the whitelabel')
    routeDbToTransaction(mock, db, tx)

    const listed = async () => (await lobby.getCasinoGamesList({ tenant: f.tenant, search: tag, limit: 50 })).map((g: any) => g.gameId)
    const vendors = async () => (await lobby.getCasinoProvidersList(f.tenant)).map((v) => v.slug)
    assert.deepEqual(await listed(), [], 'PGA off: no PGA game is listed')
    assert.ok(!(await vendors()).includes('pga-jili'), 'PGA off: its vendor is not in the provider drawer')

    // The real casinoUrl resolver: refused while off, launched through the PGA branch once on.
    const player = await f.player('REGULAR')
    const ctx = { auth: { userId: player.id, tenant: f.tenant, requestTenant: f.tenant }, request: { headers: { 'user-agent': 'Mozilla/5.0', 'x-forwarded-for': '203.0.113.9' } } } as any
    const casinoUrl = (gameId: string) => (userAppQueryResolvers as any).casinoUrl(null, { gameId }, ctx)
    const sent: any[] = []
    mock.method(globalThis, 'fetch', async (_url: string, init: any) => {
      sent.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ code: 'OK', launchType: 'url', gameUrl: 'https://games.example/pga', sessionId: 'lobby-session' }), { status: 200 })
    })
    const off = await casinoUrl(`pga_jili_${tag}`)
    assert.equal(off.meta.code, 403, JSON.stringify(off.meta)); assert.equal(sent.length, 0)

    await tx.update(t.whitelabelCasinoProviderSettings).set({ enabled: true })
      .where(and(eq(t.whitelabelCasinoProviderSettings.tenantId, f.tenant), eq(t.whitelabelCasinoProviderSettings.providerId, sync.providerId)))
    assert.deepEqual(await listed(), [`pga_jili_${tag}`], 'PGA on: listed under the prefixed id casinoUrl launches')
    assert.ok((await vendors()).includes('pga-jili'), 'PGA on: its vendor is in the provider drawer')
    const on = await casinoUrl(`pga_jili_${tag}`)
    assert.equal(on.meta.code, 200, JSON.stringify(on.meta)); assert.equal(on.data.redirectUrl, 'https://games.example/pga')
    assert.equal(sent.length, 1); assert.equal(sent[0].gameCode, `jili_${tag}`, 'PGA is sent its own gameCode'); assert.equal(sent[0].playerId, String(player.id))
    assert.equal(sent[0].playerIp, '203.0.113.9')
    // The unprefixed code is not a game here (it could be another aggregator's id).
    assert.equal((await casinoUrl(`jili_${tag}`)).meta.code, 404)
    mock.restoreAll()
  })
})
