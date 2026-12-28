import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, inArray, like } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const repo = await import('./casinoRepo.js')
const { upsertWhitelabel } = await import('../common/whitelabelRepo.js')
const { syncQtechCatalogue } = await import('@shared/casino/qtechCatalogueSync.js')
const { mapQtechGame } = await import('@shared/casino/qtechCatalogue.js')
test.before(() => guard(pool))
test.after(async () => { await pool.end() })
test.afterEach(() => mock.restoreAll())

// QTech catalogue + "off until an admin enables it" (owner 2026-12-02), on the isolated QA database.
// Every test runs in one transaction that is rolled back.

const QT = 'qtechcasino'
const uid = () => randomUUID().slice(0, 8)

async function tenants(tx: any, ...prefixes: string[]) {
  const ids = prefixes.map((p) => `${p}-${uid()}`)
  await tx.insert(t.whitelabels).values(ids.map((id) => ({ id, name: 'QTech QA', domain: id + '.invalid' })))
  return ids
}
async function providerByKey(tx: any, key: string) {
  return (await tx.select().from(t.casinoApiProviders).where(eq(t.casinoApiProviders.key, key)))[0] ?? null
}
async function qtechProvider(tx: any) {
  await tx.insert(t.casinoApiProviders).values({ key: QT, name: 'QTech' }).onConflictDoNothing()
  return providerByKey(tx, QT)
}
async function setting(tx: any, tenantId: string, providerId: number) {
  const rows = await tx.select({ enabled: t.whitelabelCasinoProviderSettings.enabled }).from(t.whitelabelCasinoProviderSettings)
    .where(and(eq(t.whitelabelCasinoProviderSettings.tenantId, tenantId), eq(t.whitelabelCasinoProviderSettings.providerId, providerId)))
  return rows[0]?.enabled ?? null
}
const qtItem = (id: string, name: string, category: string, extra: Record<string, unknown> = {}) => ({
  id, name, category, provider: { id: id.split('-')[0], name: 'Evolution Gaming' },
  images: [{ type: 'logo-square', url: `https://img.invalid/${id}.png` }], rtp: 96.5, volatility: { id: 'H', name: 'High' }, ...extra,
})
const mapped = (...items: Record<string, unknown>[]) => items.map((i) => {
  const m = mapQtechGame(i)
  if ('error' in m) throw new Error(m.error)
  return m
})
const gameByExt = async (tx: any, providerId: number, externalId: string) =>
  (await tx.select().from(t.casinoGames).where(and(eq(t.casinoGames.apiProviderId, providerId), eq(t.casinoGames.externalId, externalId))))[0]

test('a whitelabel created after QTech exists starts with QTech switched off; other providers get no row', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const qt = await qtechProvider(tx)
    await tx.insert(t.casinoApiProviders).values({ key: 'qa-other-' + uid(), name: 'Other provider' })
    const id = `qt-new-${uid()}`
    await upsertWhitelabel({ id, name: 'QTech default-off', domain: id + '.invalid' })
    const rows = await tx.select().from(t.whitelabelCasinoProviderSettings).where(eq(t.whitelabelCasinoProviderSettings.tenantId, id))
    assert.deepEqual(rows.map((r: any) => [r.providerId, r.enabled]), [[qt.id, false]])
    assert.equal(await repo.isProviderEnabledForTenant(id, qt.id), false)
    const listed = await repo.getWhitelabelCasinoProviderSettingsDb(id)
    assert.equal(listed.find((p) => p.providerKey === QT)?.enabled, false, 'Casino -> Providers shows QTech off')
  })
})

test('a whitelabel created before any QTech provider gets no provider row (the sync adds it later)', async (ctx) => {
  await rollback(db, async (tx) => {
    if (await providerByKey(tx, QT)) return ctx.skip('this QA database already holds a qtechcasino provider')
    routeDbToTransaction(mock, db, tx)
    const id = `qt-early-${uid()}`
    await upsertWhitelabel({ id, name: 'QTech early', domain: id + '.invalid' })
    const rows = await tx.select().from(t.whitelabelCasinoProviderSettings).where(eq(t.whitelabelCasinoProviderSettings.tenantId, id))
    assert.equal(rows.length, 0)
    // ... and the first sync then switches it off.
    const r = await syncQtechCatalogue(tx, mapped(qtItem('EVO-roul', 'Lightning Roulette', 'LIVECASINO/LIVECASINO/ROULETTE')))
    assert.ok(r.switchedOff.includes(id))
    assert.equal(await setting(tx, id, r.providerId), false)
  })
})

test('creating the QTech provider from the admin switches it off on every whitelabel; another key adds nothing', async (ctx) => {
  await rollback(db, async (tx) => {
    if (await providerByKey(tx, QT)) return ctx.skip('this QA database already holds a qtechcasino provider')
    routeDbToTransaction(mock, db, tx)
    const [id] = await tenants(tx, 'qt-admin')
    const row = await repo.createCasinoProviderDb({ key: QT, name: 'QTech' })
    const rows = await tx.select().from(t.whitelabelCasinoProviderSettings).where(eq(t.whitelabelCasinoProviderSettings.providerId, row.id))
    const all = await tx.select({ id: t.whitelabels.id }).from(t.whitelabels)
    assert.equal(rows.length, all.length, 'one row per whitelabel')
    assert.ok(rows.every((r: any) => r.enabled === false))
    assert.equal(await setting(tx, id, row.id), false)
    const other = await repo.createCasinoProviderDb({ key: 'qa-' + uid(), name: 'Other' })
    const otherRows = await tx.select().from(t.whitelabelCasinoProviderSettings).where(eq(t.whitelabelCasinoProviderSettings.providerId, other.id))
    assert.equal(otherRows.length, 0, 'GAP/GMAG-style providers keep "no row = enabled"')
  })
})

test('sync: off where nobody chose, admin choices kept, qt- vendors, re-sync never blanks enrichment or re-enables', async () => {
  await rollback(db, async (tx) => {
    const [a, b] = await tenants(tx, 'qt-a', 'qt-b')
    const qt = await qtechProvider(tx)
    // b's admin had already enabled QTech; a never chose.
    await tx.insert(t.whitelabelCasinoProviderSettings).values({ tenantId: b, providerId: qt.id, enabled: true })
    // A GMAG-style vendor whose bare kebab slug QTech's "BGaming" would have hit.
    await tx.insert(t.casinoVendors).values({ slug: 'bgaming', name: 'BGaming (GMAG row)' }).onConflictDoNothing()
    const gmagBgaming = (await tx.select().from(t.casinoVendors).where(eq(t.casinoVendors.slug, 'bgaming')))[0]

    const x = qtItem('EVO-x', 'Game X', 'CASINO/SLOT/5REEL', { features: ['MEGAWAYS'] })
    const y = qtItem('EVO-y', 'Game Y', 'CASINO/TABLEGAME/X')
    const z = qtItem('BG-z', 'Game Z', 'CASINO/CRASH/X', { provider: { id: 'BG', name: 'BGaming' } })
    const first = await syncQtechCatalogue(tx, mapped(x, y, z))
    assert.equal(first.providerId, qt.id)
    assert.deepEqual([first.inserted, first.updated], [3, 0])
    assert.ok(first.switchedOff.includes(a) && !first.switchedOff.includes(b))
    assert.equal(await setting(tx, a, qt.id), false)
    assert.equal(await setting(tx, b, qt.id), true, "an admin's choice is never overwritten")
    const provider = await providerByKey(tx, QT)
    assert.ok(provider.lastSyncAt, 'last_sync_at stamped')

    const games = await tx.select().from(t.casinoGames).where(eq(t.casinoGames.apiProviderId, qt.id))
    const vendorRows = await tx.select().from(t.casinoVendors).where(inArray(t.casinoVendors.id, games.map((g: any) => g.vendorId)))
    assert.deepEqual(vendorRows.map((v: any) => v.slug).sort(), ['qt-bgaming', 'qt-evolution-gaming'])
    assert.equal((await tx.select().from(t.casinoVendors).where(eq(t.casinoVendors.id, gmagBgaming.id)))[0].name, 'BGaming (GMAG row)', 'GMAG vendor untouched')
    const gx = await gameByExt(tx, qt.id, 'EVO-x')
    assert.deepEqual([gx.mainCategory, gx.rtp, gx.volatility, gx.thumbnailUrl, gx.isActive], ['slots', '96.50', 'H', 'https://img.invalid/EVO-x.png', true])
    assert.deepEqual(gx.features, ['MEGAWAYS'])
    assert.equal((await gameByExt(tx, qt.id, 'BG-z')).mainCategory, 'casino')

    // Per-whitelabel game rows: one per (tenant, game), enabled — the provider row still gates them.
    const aRows = await tx.select().from(t.whitelabelCasinoGameSettings).where(and(eq(t.whitelabelCasinoGameSettings.tenantId, a), inArray(t.whitelabelCasinoGameSettings.gameId, games.map((g: any) => g.id))))
    assert.equal(aRows.length, 3)
    assert.ok(aRows.every((r: any) => r.enabled === true))

    // An admin switches X off for everyone, and tenant a switches Y off for itself.
    await tx.update(t.casinoGames).set({ isActive: false }).where(eq(t.casinoGames.id, gx.id))
    const gy = await gameByExt(tx, qt.id, 'EVO-y')
    await tx.update(t.whitelabelCasinoGameSettings).set({ enabled: false })
      .where(and(eq(t.whitelabelCasinoGameSettings.tenantId, a), eq(t.whitelabelCasinoGameSettings.gameId, gy.id)))

    // Re-sync: X comes back without images/rtp/volatility/features, Y is renamed, Z is gone upstream.
    const xBare = { id: 'EVO-x', name: 'Game X', category: 'CASINO/SLOT/5REEL', provider: { id: 'EVO', name: 'Evolution Gaming' } }
    const second = await syncQtechCatalogue(tx, mapped(xBare, { ...y, name: 'Game Y Deluxe' }), { deactivateMissing: true })
    assert.deepEqual([second.inserted, second.updated, second.deactivated, second.tenantGameRowsAdded], [0, 2, 1, 0])
    assert.deepEqual(second.switchedOff, [])
    const gx2 = await gameByExt(tx, qt.id, 'EVO-x')
    assert.equal(gx2.isActive, false, 'a game an admin switched off stays off')
    assert.deepEqual([gx2.rtp, gx2.volatility, gx2.thumbnailUrl], ['96.50', 'H', 'https://img.invalid/EVO-x.png'], 'enrichment never blanked')
    assert.deepEqual(gx2.features, ['MEGAWAYS'])
    assert.equal((await gameByExt(tx, qt.id, 'EVO-y')).name, 'Game Y Deluxe')
    assert.equal((await gameByExt(tx, qt.id, 'BG-z')).isActive, false, '--deactivate-missing is soft')
    const ySetting = await tx.select().from(t.whitelabelCasinoGameSettings)
      .where(and(eq(t.whitelabelCasinoGameSettings.tenantId, a), eq(t.whitelabelCasinoGameSettings.gameId, gy.id)))
    assert.equal(ySetting[0].enabled, false, "a whitelabel's own game switch-off is kept")
  })
})

test('Generate categories: QTech off gives exactly the GMAG template; QTech on adds its tabs and maps only its own games', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const [tenant] = await tenants(tx, 'qt-cat')
    await tx.insert(t.casinoApiProviders).values({ key: 'gmagcasino', name: 'GM-Ag Casino' }).onConflictDoNothing()
    const gmag = await providerByKey(tx, 'gmagcasino')
    const gmagGameCount = (await tx.select({ id: t.casinoGames.id }).from(t.casinoGames).where(eq(t.casinoGames.apiProviderId, gmag.id))).length
    assert.equal(gmagGameCount, 0, 'the QA database must not hold a GMAG catalogue (the test reads every eligible game)')
    const [vendor] = await tx.insert(t.casinoVendors).values({ slug: 'qa-gmag-' + uid(), name: 'QA GMAG vendor' }).returning()
    const gmagGames = await tx.insert(t.casinoGames).values([
      ['Aviator', 'casino'], ['Lightning Roulette', 'live_casino'], ['Book of Dead', 'slots'],
    ].map(([name, mainCategory]) => ({ apiProviderId: gmag.id, vendorId: vendor.id, mainCategory: mainCategory as any, externalId: 'qa-' + uid(), name, slug: name.toLowerCase().replace(/ /g, '-') }))).returning()
    const sync = await syncQtechCatalogue(tx, mapped(
      qtItem('SPB-aviator', 'Aviator', 'CASINO/CRASH/X'),
      qtItem('EVO-crazytime', 'Crazy Time', 'LIVECASINO/GAME_SHOW/WHEEL'),
      qtItem('JDB-fishing', 'Fishing Kingdom', 'CASINO/SHOOTING/X'),
    ))
    const qtGameIds = (await tx.select({ id: t.casinoGames.id }).from(t.casinoGames).where(eq(t.casinoGames.apiProviderId, sync.providerId))).map((g: any) => g.id)
    assert.equal(await setting(tx, tenant, sync.providerId), false)

    const categories = async () => tx.select().from(t.casinoCategories).where(eq(t.casinoCategories.tenantId, tenant))
    const membership = async () => {
      const rows = await tx.select({ gameId: t.casinoCategoryGames.gameId, main: t.casinoCategories.mainCategory, slug: t.casinoCategories.slug })
        .from(t.casinoCategoryGames).innerJoin(t.casinoCategories, eq(t.casinoCategories.id, t.casinoCategoryGames.categoryId))
        .where(eq(t.casinoCategories.tenantId, tenant))
      const out = new Map<number, string[]>()
      for (const r of rows) out.set(r.gameId, [...(out.get(r.gameId) ?? []), `${r.main}:${r.slug}`].sort())
      return out
    }
    const spec = (c: any) => `${c.mainCategory}:${c.slug}:${c.name}:${c.order}:${c.type ?? 'general'}`

    // QTech off: byte-for-byte what a GMAG whitelabel got before QTech existed.
    await repo.provisionCasinoCategoriesFromProvidersForTenant(tenant)
    assert.deepEqual((await categories()).map(spec).sort(), repo.GMAG_DEFAULT_CASINO_CATEGORIES.map(spec).sort())
    const before = await membership()
    assert.ok(qtGameIds.every((id: number) => !before.has(id)), 'no QTech game placed while QTech is off')
    assert.deepEqual(before.get(gmagGames[0].id), ['casino:table-games'], 'GMAG Aviator: GW fallback')

    // An admin enables QTech, then generates again.
    await repo.toggleWhitelabelCasinoProviderDb(tenant, sync.providerId, true)
    await repo.provisionCasinoCategoriesFromProvidersForTenant(tenant)
    const after = await categories()
    const keys = new Set(after.map((c: any) => `${c.mainCategory}:${c.slug}`))
    for (const c of repo.GMAG_DEFAULT_CASINO_CATEGORIES) assert.ok(keys.has(`${c.mainCategory}:${c.slug}`), `kept ${c.slug}`)
    for (const s of ['casino:crash-games', 'casino:others', 'live_casino:live-dragon-tiger']) assert.ok(keys.has(s), `added ${s}`)
    // The admin's Live Casino tab reads main live_casino and casino: one category per game type there (owner 2026-12-28).
    const names = after.map((c: any) => `${c.mainCategory === 'slots' ? 'slots' : 'live'}:${c.name.toLowerCase()}`)
    assert.equal(new Set(names).size, names.length, 'no tab shows the same category twice')
    const now = await membership()
    for (const g of gmagGames) assert.deepEqual(now.get(g.id), before.get(g.id), `GMAG ${g.name} placed exactly as before`)
    const qtByExt = async (ext: string) => (await gameByExt(tx, sync.providerId, ext)).id
    assert.deepEqual(now.get(await qtByExt('SPB-aviator')), ['casino:crash-games'])
    assert.deepEqual(now.get(await qtByExt('EVO-crazytime')), ['live_casino:live-game-shows'])
    assert.deepEqual(now.get(await qtByExt('JDB-fishing')), ['casino:others'])
    // Lounges survive the regeneration for QTech too: one per admin tab.
    assert.deepEqual(after.filter((c: any) => c.type === 'lounge').map((c: any) => c.mainCategory).sort(), ['live_casino', 'slots'])
    assert.ok((await tx.select().from(t.casinoVendors).where(like(t.casinoVendors.slug, 'qt-%'))).length >= 1)
  })
})
