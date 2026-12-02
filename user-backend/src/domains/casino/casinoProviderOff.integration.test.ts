import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const repo = await import('../../repos/userAppRepo.js')
const { userAppQueryResolvers } = await import('../userApp/resolvers/queries.js')
test.before(() => guard(pool)); test.after(() => pool.end()); test.afterEach(() => mock.restoreAll())

// QTech starts switched off on every whitelabel (a provider-settings row with enabled=false).
// The main game list and casinoUrl already honoured that row; the provider drawer, Liked and
// Recent games and the legacy gapCasinoUrl did not, so an off aggregator still leaked through.

async function setup(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  const provider = async (key: string) =>
    (await tx.insert(t.casinoApiProviders).values({ key, name: 'Provider off QA' })
      .onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { key } }).returning())[0]
  const game = async (providerId: number, label: string) => {
    const code = randomUUID()
    // A leading "000" keeps the vendor inside the drawer's name-ordered page on a busy database.
    const [vendor] = await tx.insert(t.casinoVendors).values({ name: `000 ${label} ${code.slice(0, 8)}`, slug: code }).returning()
    const [row] = await tx.insert(t.casinoGames).values({ apiProviderId: providerId, vendorId: vendor.id, mainCategory: 'casino', externalId: code, slug: code, name: `${label} game`, isActive: true }).returning()
    return { vendor, game: row }
  }
  const qt = await provider('qtechcasino')
  const gap = await provider('gapcasino')
  const qtGame = await game(qt.id, 'QT off QA')
  const gapGame = await game(gap.id, 'GAP on QA')
  await tx.insert(t.whitelabelCasinoProviderSettings).values({ tenantId: f.tenant, providerId: qt.id, enabled: false })
  for (const g of [qtGame, gapGame]) {
    await tx.insert(t.casinoLikes).values({ tenant: f.tenant, userId: player.id, gameId: g.game.externalId })
    await tx.insert(t.casinoRecent).values({ tenant: f.tenant, userId: player.id, gameId: g.game.externalId })
  }
  routeDbToTransaction(mock, db, tx)
  mock.method(globalThis, 'fetch', async () => { throw new Error('no provider call from a test') })
  const setQtEnabled = (enabled: boolean) => tx.update(t.whitelabelCasinoProviderSettings).set({ enabled })
    .where(and(eq(t.whitelabelCasinoProviderSettings.tenantId, f.tenant), eq(t.whitelabelCasinoProviderSettings.providerId, qt.id)))
  return { f, player, qtGame, gapGame, setQtEnabled }
}

test('an aggregator switched off for a whitelabel leaves its vendors out of the provider drawer', async () => {
  await rollback(db, async tx => {
    const s = await setup(tx)
    let names = (await repo.getCasinoProvidersList(s.f.tenant)).map((v) => v.name)
    assert.ok(!names.includes(s.qtGame.vendor.name), 'the off aggregator\'s vendor is hidden')
    assert.ok(names.includes(s.gapGame.vendor.name), 'an enabled aggregator\'s vendor is listed')
    await s.setQtEnabled(true)
    names = (await repo.getCasinoProvidersList(s.f.tenant)).map((v) => v.name)
    assert.ok(names.includes(s.qtGame.vendor.name), 'switched on, its vendor is listed')
    mock.restoreAll()
  })
})

test('Liked and Recent games hide the games of an aggregator switched off for the whitelabel', async () => {
  await rollback(db, async tx => {
    const s = await setup(tx)
    const ids = async () => ({
      liked: (await repo.listLikedCasinoGames(s.player.id, s.f.tenant)).map((g) => g.gameId),
      recent: (await repo.listRecentCasinoGames(s.player.id, s.f.tenant)).map((g) => g.gameId),
    })
    let seen = await ids()
    for (const list of [seen.liked, seen.recent]) {
      assert.ok(!list.includes(s.qtGame.game.externalId), 'the off aggregator\'s game is hidden')
      assert.ok(list.includes(s.gapGame.game.externalId), 'an enabled aggregator\'s game is shown')
    }
    await s.setQtEnabled(true)
    seen = await ids()
    assert.ok(seen.liked.includes(s.qtGame.game.externalId) && seen.recent.includes(s.qtGame.game.externalId), 'switched on, it is shown again')
    mock.restoreAll()
  })
})

test('launch: casinoUrl refuses an off aggregator\'s game; gapCasinoUrl launches GAP games only', async () => {
  await rollback(db, async tx => {
    const s = await setup(tx)
    const ctx = { auth: { userId: s.player.id, tenant: s.f.tenant, requestTenant: s.f.tenant } } as any
    const resolvers = userAppQueryResolvers as any
    const viaCasinoUrl = await resolvers.casinoUrl(null, { gameId: s.qtGame.game.externalId }, ctx)
    assert.equal(viaCasinoUrl.meta.code, 403, JSON.stringify(viaCasinoUrl.meta))
    const viaGapUrl = await resolvers.gapCasinoUrl(null, { gameId: s.qtGame.game.externalId }, ctx)
    assert.equal(viaGapUrl.meta.code, 404, 'a QTech game is not a GAP game')
    mock.restoreAll()
  })
})
