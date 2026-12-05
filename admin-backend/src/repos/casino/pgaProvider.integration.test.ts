import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, eq as eqOp, like } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'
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
    assert.deepEqual(on.get(ids.ezugi_Baccarat), ['live_casino:live-baccarat'])
    assert.deepEqual(on.get(ids.jili_MegaJackpot), ['slots:jackpot-slots'])
    assert.deepEqual(on.get(ids.jili_Keno), ['casino:lottery'])
  })
})
