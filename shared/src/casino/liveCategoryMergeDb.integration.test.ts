import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { mergeLiveCasinoCategoriesForTenant, readTenantCategoryRows } from './liveCategoryMergeDb.js'

// Opt in to an explicitly named test database; every fixture runs in one transaction that is rolled back.
const url = process.env.CASINO_MERGE_TEST_DATABASE_URL
const pool = url ? new pg.Pool({ connectionString: url, max: 2 }) : null
after(async () => { await pool?.end() })

async function rolledBack(run: (client: pg.PoolClient) => Promise<void>) {
  const client = await pool!.connect()
  try {
    assert.match((await client.query('SELECT current_database() AS name')).rows[0].name, /test/i, 'a test database only')
    await client.query('BEGIN')
    await run(client)
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
}

/** A tenant shaped like asiaclub on 2026-12-28: live twins beside casino categories, two lounges on the Live Casino tab. */
async function asiaclubLike(client: pg.PoolClient) {
  const tenant = 'merge-test-' + randomUUID().slice(0, 12)
  const other = 'merge-other-' + randomUUID().slice(0, 12)
  await client.query(`INSERT INTO whitelabels (id, name, domain) VALUES ($1, 'Merge test', $2), ($3, 'Merge other', $4)`, [tenant, tenant + '.invalid', other, other + '.invalid'])
  const provider = (await client.query(`INSERT INTO casino_api_providers (key, name) VALUES ($1, 'Merge test') RETURNING id`, [randomUUID()])).rows[0].id
  const vendor = (await client.query(`INSERT INTO casino_vendors (name, slug) VALUES ($1, $2) RETURNING id`, Array(2).fill('merge-' + randomUUID()))).rows[0].id
  const game = async (main: string) => (await client.query(
    `INSERT INTO casino_games (api_provider_id, vendor_id, main_category, external_id, name, slug) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [provider, vendor, main, ...Array(3).fill('merge-' + randomUUID())])).rows[0].id as number
  const category = async (t: string, main: string, slug: string, name: string, order: number, type = 'general') => (await client.query(
    `INSERT INTO casino_categories (tenant_id, main_category, type, name, slug, "order") VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [t, main, type, name, slug, order])).rows[0].id as number
  const link = async (categoryId: number, gameId: number, order: number, imageData: string | null = null) => {
    await client.query(`INSERT INTO casino_category_games (category_id, game_id, "order", image_data) VALUES ($1, $2, $3, $4)`, [categoryId, gameId, order, imageData])
  }
  const live = [await game('live_casino'), await game('live_casino'), await game('live_casino')]
  const table = [await game('casino'), await game('casino')]
  const c = {
    liveRoulette: await category(tenant, 'live_casino', 'live-roulette', 'Live Roulette', 1),
    liveBlackjack: await category(tenant, 'live_casino', 'live-blackjack', 'Live Blackjack', 2),
    liveTeenPatti: await category(tenant, 'live_casino', 'live-teen-patti', 'Live Teen Patti', 5),
    liveLounge: await category(tenant, 'live_casino', 'casino-lounge', 'Casino lounge', 90, 'lounge'),
    roulette: await category(tenant, 'casino', 'roulette', 'Roulette', 3),
    blackjack: await category(tenant, 'casino', 'blackjack', 'Blackjack', 2),
    casinoLounge: await category(tenant, 'casino', 'casino-lounge', 'Casino lounge', 90, 'lounge'),
    slotsLounge: await category(tenant, 'slots', 'casino-lounge', 'Casino lounge', 90, 'lounge'),
    otherRoulette: await category(other, 'live_casino', 'live-roulette', 'Live Roulette', 1),
  }
  await link(c.liveRoulette, live[0], 0); await link(c.liveRoulette, live[1], 1); await link(c.liveRoulette, table[0], 2)
  await link(c.roulette, table[0], 0); await link(c.roulette, table[1], 7)
  await link(c.liveBlackjack, live[2], 0)
  await link(c.liveTeenPatti, live[1], 0)
  await link(c.liveLounge, live[0], 0, 'data:image/png;base64,AAAA')
  await link(c.otherRoulette, live[0], 0)
  return { tenant, other, live, table, c }
}

const links = async (client: pg.PoolClient, categoryId: number) => (await client.query(
  `SELECT game_id, "order", image_data FROM casino_category_games WHERE category_id = $1 ORDER BY "order", id`, [categoryId])).rows

test('the merge folds live twins into their casino category, renames the rest, drops the empty lounge, and only for that tenant', { skip: !url }, () => rolledBack(async (client) => {
  const f = await asiaclubLike(client)
  const result = await mergeLiveCasinoCategoriesForTenant(client, f.tenant)

  assert.deepEqual(result.applied, { gamesMoved: 3, categoriesDeleted: 2, renamed: 1, loungesRemoved: 1 })
  // Roulette keeps its games and order; live tables follow after its last one, in their old order, without a repeat.
  assert.deepEqual((await links(client, f.c.roulette)).map(r => [r.game_id, r.order]), [[f.table[0], 0], [f.table[1], 7], [f.live[0], 8], [f.live[1], 9]])
  assert.deepEqual((await links(client, f.c.blackjack)).map(r => r.game_id), [f.live[2]])
  const after = await readTenantCategoryRows(client, f.tenant)
  assert.deepEqual(after.map(r => `${r.mainCategory}:${r.slug}:${r.name}`).sort(), [
    'casino:blackjack:Blackjack', 'casino:roulette:Roulette', 'live_casino:casino-lounge:Casino lounge',
    'live_casino:live-teen-patti:Teen Patti', 'slots:casino-lounge:Casino lounge',
  ])
  assert.deepEqual((await links(client, f.c.liveLounge)).map(r => r.image_data), ['data:image/png;base64,AAAA'], 'the lounge with games keeps them and their artwork')
  assert.deepEqual((await links(client, f.c.liveTeenPatti)).map(r => r.game_id), [f.live[1]])
  // Another tenant's categories are untouched.
  assert.deepEqual((await readTenantCategoryRows(client, f.other)).map(r => `${r.slug}:${r.name}:${r.gameIds.join(',')}`), [`live-roulette:Live Roulette:${f.live[0]}`])

  const again = await mergeLiveCasinoCategoriesForTenant(client, f.tenant)
  assert.deepEqual(again.applied, { gamesMoved: 0, categoriesDeleted: 0, renamed: 0, loungesRemoved: 0 }, 'a second run changes nothing')
}))

test('a tenant that does not exist is refused', { skip: !url }, () => rolledBack(async (client) => {
  await assert.rejects(mergeLiveCasinoCategoriesForTenant(client, 'no-such-tenant-' + randomUUID()), /no whitelabel/i)
}))
