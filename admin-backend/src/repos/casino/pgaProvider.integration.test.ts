import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, eq as eqOp, like } from 'drizzle-orm'
import { fixture, isolateDatabase, rollback, routeDbToTransaction, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const repo = await import('./casinoRepo.js')
const { upsertWhitelabel } = await import('../common/whitelabelRepo.js')
const { syncPgaCatalogue } = await import('@shared/casino/pgaCatalogueSync.js')
const { mapPgaGame, readPgaProviders } = await import('@shared/casino/pgaCatalogue.js')
test.before(() => guard(pool))
test.after(async () => { await pool.end() })
test.afterEach(() => mock.restoreAll())

// PGA catalogue + "off until an admin enables it" (same rule as QTech), on the isolated QA database.
// Every test runs in one transaction that is rolled back.

const PGA = 'pgacasino'
const uid = () => randomUUID().slice(0, 8)
const providers = readPgaProviders([{ providerId: 'jili', name: 'JILI' }, { providerId: 'ezugi', name: 'Ezugi' }, { providerId: 'v8', name: 'V8 棋牌' }])
const pgaRow = (gameCode: string, name: string, gameType: string, extra: Record<string, unknown> = {}) => ({
  gameCode, name, providerId: gameCode.split('_')[0], gameType, devices: ['desktop', 'mobile'], currencies: ['INR'], countryBlocks: [],
  thumbnailUrl: `https://img.invalid/${gameCode}.png`, rtp: '96.50', freegame: false, freespin: false, buyFeature: false, hasJackpot: false, releaseAt: null, ...extra,
})
const mapped = (...rows: Record<string, unknown>[]) => rows.map((r) => {
  const m = mapPgaGame(r, providers, { currency: 'INR', country: 'IN' })
  if ('error' in m || 'skip' in m) throw new Error(JSON.stringify(m))
  return m
})
async function tenants(tx: any, ...prefixes: string[]) {
  const ids = prefixes.map((p) => `${p}-${uid()}`)
  await tx.insert(t.whitelabels).values(ids.map((id) => ({ id, name: 'PGA QA', domain: id + '.invalid' })))
  return ids
}
async function setting(tx: any, tenantId: string, providerId: number) {
  const rows = await tx.select({ enabled: t.whitelabelCasinoProviderSettings.enabled }).from(t.whitelabelCasinoProviderSettings)
    .where(and(eqOp(t.whitelabelCasinoProviderSettings.tenantId, tenantId), eqOp(t.whitelabelCasinoProviderSettings.providerId, providerId)))
  return rows[0]?.enabled ?? null
}
const gameByExt = async (tx: any, providerId: number, externalId: string) =>
  (await tx.select().from(t.casinoGames).where(and(eqOp(t.casinoGames.apiProviderId, providerId), eqOp(t.casinoGames.externalId, externalId))))[0]

test('sync: PGA off on every existing whitelabel, admin choices kept on re-sync, pga- vendors and pga_ game ids', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const [a, b] = await tenants(tx, 'pga-a', 'pga-b')
    const games = mapped(pgaRow('jili_Aviator', 'Aviator', 'crash'), pgaRow('v8_Baccarat', 'Baccarat', 'table'))
    const first = await syncPgaCatalogue(tx, games)
    assert.ok(first.switchedOff.includes(a) && first.switchedOff.includes(b))
    assert.equal(await setting(tx, a, first.providerId), false)
    assert.equal(first.inserted, 2)
    const aviator = await gameByExt(tx, first.providerId, 'pga_jili_Aviator')
    assert.equal(aviator.name, 'Aviator'); assert.equal(aviator.mainCategory, 'casino')
    assert.equal((aviator.features as any).gameType, 'crash'); assert.equal((aviator.features as any).pgaGameCode, 'jili_Aviator')
    const vendors = await tx.select().from(t.casinoVendors).where(like(t.casinoVendors.slug, 'pga-%'))
    assert.ok(vendors.some((v: any) => v.slug === 'pga-v8' && v.name === 'V8'), 'vendor names keep their Latin part')

    // An admin enables PGA on one whitelabel; a re-sync keeps that choice and adds nothing twice.
    await repo.toggleWhitelabelCasinoProviderDb(a, first.providerId, true)
    const again = await syncPgaCatalogue(tx, games)
    assert.equal(again.providerId, first.providerId); assert.equal(again.inserted, 0); assert.equal(again.updated, 2)
    assert.equal(await setting(tx, a, first.providerId), true)
    assert.equal(await setting(tx, b, first.providerId), false)
  })
})

test('a whitelabel created after PGA exists starts with PGA switched off', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const sync = await syncPgaCatalogue(tx, mapped(pgaRow('jili_Fortune', 'Fortune Gems', 'slots')))
    const id = `pga-new-${uid()}`
    await upsertWhitelabel({ id, name: 'PGA default-off', domain: id + '.invalid' })
    assert.equal(await setting(tx, id, sync.providerId), false)
    assert.equal(await repo.isProviderEnabledForTenant(id, sync.providerId), false)
    const listed = await repo.getWhitelabelCasinoProviderSettingsDb(id)
    assert.equal(listed.find((p) => p.providerKey === PGA)?.enabled, false, 'Casino -> Providers shows PGA off')
  })
})

test('Generate categories: PGA off places none of its games; PGA on adds the aggregator tabs and maps by PGA game type', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const [tenant] = await tenants(tx, 'pga-cat')
    await tx.insert(t.casinoApiProviders).values({ key: 'gmagcasino', name: 'GM-Ag Casino' }).onConflictDoNothing()
    const sync = await syncPgaCatalogue(tx, mapped(
      pgaRow('jili_Aviator2', 'Sky Pilot', 'crash'),
      pgaRow('jili_FishHunter', 'Fish Hunter', 'fish'),
      pgaRow('ezugi_Baccarat', 'Baccarat Live', 'live'),
      pgaRow('jili_MegaJackpot', 'Mega Jackpot Gems', 'slots'),
      pgaRow('jili_Keno', 'Keno 80', 'lotto'),
    ))
    const ids = Object.fromEntries(await Promise.all(['jili_Aviator2', 'jili_FishHunter', 'ezugi_Baccarat', 'jili_MegaJackpot', 'jili_Keno']
      .map(async (c) => [c, (await gameByExt(tx, sync.providerId, 'pga_' + c)).id])))
    const membership = async () => {
      const rows = await tx.select({ gameId: t.casinoCategoryGames.gameId, main: t.casinoCategories.mainCategory, slug: t.casinoCategories.slug })
        .from(t.casinoCategoryGames).innerJoin(t.casinoCategories, eq(t.casinoCategories.id, t.casinoCategoryGames.categoryId))
        .where(eq(t.casinoCategories.tenantId, tenant))
      const out = new Map<number, string[]>()
      for (const r of rows) out.set(r.gameId, [...(out.get(r.gameId) ?? []), `${r.main}:${r.slug}`].sort())
      return out
    }

    await repo.provisionCasinoCategoriesFromProvidersForTenant(tenant)
    const off = await membership()
    assert.ok(Object.values(ids).every((id) => !off.has(id)), 'no PGA game placed while PGA is off')

    await repo.toggleWhitelabelCasinoProviderDb(tenant, sync.providerId, true)
    await repo.provisionCasinoCategoriesFromProvidersForTenant(tenant)
    const keys = new Set((await tx.select().from(t.casinoCategories).where(eq(t.casinoCategories.tenantId, tenant))).map((c: any) => `${c.mainCategory}:${c.slug}`))
    for (const s of ['casino:crash-games', 'casino:lottery', 'casino:others']) assert.ok(keys.has(s), `added ${s}`)
    const on = await membership()
    assert.deepEqual(on.get(ids.jili_Aviator2), ['casino:crash-games'], 'placed by PGA game type, not by name')
    assert.deepEqual(on.get(ids.jili_FishHunter), ['casino:others'])
    assert.deepEqual(on.get(ids.ezugi_Baccarat), ['casino:baccarat'], 'a live table joins the Baccarat category (owner 2026-12-28)')
    assert.deepEqual(on.get(ids.jili_MegaJackpot), ['slots:jackpot-slots'])
    assert.deepEqual(on.get(ids.jili_Keno), ['casino:lottery'])
  })
})

test('delete-missing: an unlisted game no bet points at is removed with its rows; one with a bet stays, switched off; listed games and other providers are untouched', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const f = await fixture(tx)
    const staging = mapped(pgaRow('jili_Keep', 'Keep Me', 'slots'), pgaRow('jili_OldPlain', 'Old Plain', 'slots'), pgaRow('jili_OldPlayed', 'Old Played', 'slots'))
    const first = await syncPgaCatalogue(tx, staging)
    const keep = await gameByExt(tx, first.providerId, 'pga_jili_Keep')
    const plain = await gameByExt(tx, first.providerId, 'pga_jili_OldPlain')
    const played = await gameByExt(tx, first.providerId, 'pga_jili_OldPlayed')

    // Everything that can point at a game: the per-whitelabel row the sync made, a super admin override, a category link, a bet.
    const settingsFor = async (gameId: number) => (await tx.select().from(t.whitelabelCasinoGameSettings).where(eqOp(t.whitelabelCasinoGameSettings.gameId, gameId))).length
    assert.ok(await settingsFor(plain.id) >= 1, 'the sync gave the game a per-whitelabel row')
    await tx.insert(t.whitelabelCasinoGameSuperAdminOverride).values({ tenantId: f.tenant, gameId: plain.id })
    const [category] = await tx.insert(t.casinoCategories).values({ tenantId: f.tenant, mainCategory: 'slots', name: 'Delete QA', slug: 'delete-qa-' + uid() }).returning()
    await tx.insert(t.casinoCategoryGames).values([{ categoryId: category.id, gameId: plain.id }, { categoryId: category.id, gameId: keep.id }])
    const player = await f.player()
    await tx.insert(t.casinoBets).values({
      tenant: f.tenant, whitelabelId: f.tenant, userId: player.id, gameId: played.id, providerId: first.providerId,
      vendorId: played.vendorId, vendorName: 'JILI', stake: '10', payout: '0', winAmount: '0', status: 'lost',
    })
    // Another provider's game that PGA of course does not list.
    const [other] = await tx.insert(t.casinoApiProviders).values({ key: 'qa-other-' + uid(), name: 'Other QA' }).returning()
    const [foreign] = await tx.insert(t.casinoGames).values({ apiProviderId: other.id, vendorId: keep.vendorId, mainCategory: 'slots', externalId: 'jili_OldPlain', name: 'Foreign', slug: 'foreign-' + uid() }).returning()

    const production = mapped(pgaRow('jili_Keep', 'Keep Me', 'slots'), pgaRow('jili_New', 'Brand New', 'slots'))
    const r = await syncPgaCatalogue(tx, production, { deleteMissing: true })

    assert.equal(await gameByExt(tx, first.providerId, 'pga_jili_OldPlain'), undefined, 'the unplayed staging game is gone')
    assert.equal(await settingsFor(plain.id), 0, 'with its per-whitelabel rows')
    assert.equal((await tx.select().from(t.whitelabelCasinoGameSuperAdminOverride).where(eqOp(t.whitelabelCasinoGameSuperAdminOverride.gameId, plain.id))).length, 0)
    const links = (await tx.select({ gameId: t.casinoCategoryGames.gameId }).from(t.casinoCategoryGames).where(eqOp(t.casinoCategoryGames.categoryId, category.id))).map((row: any) => row.gameId)
    assert.deepEqual(links, [keep.id], 'its category link went with it; the listed game keeps its place')

    const playedNow = await gameByExt(tx, first.providerId, 'pga_jili_OldPlayed')
    assert.equal(playedNow.id, played.id, 'a game with a bet is never removed')
    assert.equal(playedNow.isActive, false, 'it is switched off instead')
    assert.equal((await tx.select().from(t.casinoBets).where(eqOp(t.casinoBets.gameId, played.id))).length, 1, 'and its bet is still there')

    const keepNow = await gameByExt(tx, first.providerId, 'pga_jili_Keep')
    assert.equal(keepNow.id, keep.id); assert.equal(keepNow.isActive, true)
    assert.ok((await gameByExt(tx, first.providerId, 'pga_jili_New')).isActive, 'the production-only game was added')
    assert.equal((await tx.select().from(t.casinoGames).where(eqOp(t.casinoGames.id, foreign.id))).length, 1, 'another provider is not touched')

    assert.ok(r.deleted >= 1 && r.deactivated >= 1)
    assert.equal(r.inserted, 1); assert.equal(r.updated, 1)
    assert.equal(r.after.games, r.before.games - r.deleted + r.inserted, 'the counts add up')

    // A second run has nothing left to remove, and does not bring the played game back.
    const again = await syncPgaCatalogue(tx, production, { deleteMissing: true })
    assert.equal(again.deleted, 0); assert.equal(again.deactivated, 0)
    assert.equal((await gameByExt(tx, first.providerId, 'pga_jili_OldPlayed')).isActive, false)
  })
})

test('deactivate-missing alone removes nothing: an unlisted game is only switched off', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const first = await syncPgaCatalogue(tx, mapped(pgaRow('jili_SoftKeep', 'Soft Keep', 'slots'), pgaRow('jili_SoftOld', 'Soft Old', 'slots')))
    const r = await syncPgaCatalogue(tx, mapped(pgaRow('jili_SoftKeep', 'Soft Keep', 'slots')), { deactivateMissing: true })
    assert.equal(r.deleted, 0)
    const old = await gameByExt(tx, first.providerId, 'pga_jili_SoftOld')
    assert.ok(old, 'the row stays'); assert.equal(old.isActive, false)
  })
})
