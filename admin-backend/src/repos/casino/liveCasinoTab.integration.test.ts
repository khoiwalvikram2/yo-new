/**
 * The admin's Live Casino tab holds the old Casino tab (owner 2026-12-19), against DATABASE_URL, READ ONLY: the
 * category list, a game's categories, the vendor list and the games list of the Live Casino tab read live_casino and
 * casino rows; Slots stays slots only.
 *   node --env-file-if-exists=.env --test --import tsx src/repos/casino/liveCasinoTab.integration.test.ts
 */
import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'
import { db, pool } from '@src/db/client.js'
import { getCategoriesForGameDb, listCasinoCategoriesDb, listCasinoGamesPagedDb, listCasinoVendorsWithSettingsDb, listVendorsByProviderAndCategoryDb } from './casinoRepo.js'

after(async () => {
  await pool.end().catch(() => {})
})

const rows = async <T>(query: ReturnType<typeof sql>) => (await db.execute(query)).rows as T[]

/** The whitelabel with the most casino-tab categories, or null. */
async function casinoTenant(): Promise<string | null> {
  const [row] = await rows<{ tenant_id: string }>(sql`
    SELECT tenant_id FROM casino_categories WHERE main_category::text = 'casino' GROUP BY tenant_id ORDER BY COUNT(*) DESC, tenant_id LIMIT 1`)
  return row?.tenant_id ?? null
}

describe('the Live Casino tab reads the Casino tab too (read only)', () => {
  it('categories: every live and casino category, live first, each tab in its own order', async (t) => {
    const tenant = await casinoTenant()
    if (!tenant) return t.skip('no casino category in this database')
    const expected = await rows<{ id: number }>(sql`
      SELECT id FROM casino_categories WHERE tenant_id = ${tenant} AND main_category::text IN ('live_casino', 'casino')
      ORDER BY main_category::text = 'live_casino' DESC, COALESCE("order", 999999), id`)
    const listed = await listCasinoCategoriesDb(tenant, 'live_casino')
    assert.deepEqual(listed.map((c) => Number(c.id)), expected.map((c) => Number(c.id)))
    assert.ok(listed.some((c) => c.mainCategory === 'casino'), 'a casino category is listed')
  })

  it('categories: Slots lists slots only', async (t) => {
    const tenant = await casinoTenant()
    if (!tenant) return t.skip('no casino category in this database')
    const listed = await listCasinoCategoriesDb(tenant, 'slots')
    assert.ok(listed.every((c) => c.mainCategory === 'slots'))
  })

  it('a game\'s categories on the Live Casino tab include its casino categories', async (t) => {
    const [member] = await rows<{ tenant_id: string; game_id: number; category_id: number }>(sql`
      SELECT c.tenant_id, cg.game_id, c.id AS category_id FROM casino_category_games cg
      JOIN casino_categories c ON c.id = cg.category_id WHERE c.main_category::text = 'casino' ORDER BY cg.id LIMIT 1`)
    if (!member) return t.skip('no game in a casino category')
    const found = await getCategoriesForGameDb(member.tenant_id, Number(member.game_id), 'live_casino')
    assert.ok(found.some((c) => Number(c.id) === Number(member.category_id)))
  })

  it('vendors: each vendor with a live or casino game', async (t) => {
    const expected = await rows<{ vendor_id: number }>(sql`
      SELECT DISTINCT vendor_id FROM casino_games WHERE main_category::text IN ('live_casino', 'casino') ORDER BY vendor_id`)
    if (!expected.some(() => true)) return t.skip('no live or casino game')
    const listed = await listVendorsByProviderAndCategoryDb(undefined, 'live_casino')
    assert.deepEqual(listed.map((v) => Number(v.id)).sort((a, b) => a - b), expected.map((r) => Number(r.vendor_id)))
  })

  it('vendors with settings: each counted over its active live and casino games', async (t) => {
    const expected = await rows<{ vendor_id: number; n: number }>(sql`
      SELECT vendor_id, COUNT(*)::int AS n FROM casino_games WHERE is_active AND main_category::text IN ('live_casino', 'casino')
      GROUP BY vendor_id ORDER BY vendor_id`)
    if (!expected.some(() => true)) return t.skip('no live or casino game')
    const listed = await listCasinoVendorsWithSettingsDb(undefined, undefined, 'live_casino')
    const counts = new Map(listed.map((v) => [Number(v.id), Number(v.gamesCount)]))
    for (const row of expected) assert.equal(counts.get(Number(row.vendor_id)), Number(row.n), `vendor ${row.vendor_id}`)
  })

  it('games: the Live Casino list counts live and casino games', async (t) => {
    const [row] = await rows<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM casino_games WHERE is_active AND main_category::text IN ('live_casino', 'casino')`)
    if (!Number(row?.n)) return t.skip('no live or casino game')
    const page = await listCasinoGamesPagedDb({ category: 'live_casino', page: 1, pageSize: 1, enabled: true })
    assert.equal(Number(page.total), Number(row.n))
  })
})
