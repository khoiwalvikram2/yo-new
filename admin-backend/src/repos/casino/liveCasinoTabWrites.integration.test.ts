/**
 * The admin's Live Casino tab holds the old Casino tab (owner 2026-12-19): the writes. Reordering the Live Casino
 * tab's categories numbers its casino categories with the live ones and moves them onto live_casino, so the player's
 * Live Casino page (live categories first) shows the admin's order; Slots is left as it was. A Live Casino lounge
 * takes casino games. Rolled-back fixtures on CASINO_LOUNGE_TEST_DATABASE_URL (a database named *test*).
 *   CASINO_LOUNGE_TEST_DATABASE_URL=... node --env-file-if-exists=.env --test --import tsx src/repos/casino/liveCasinoTabWrites.integration.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import * as schema from '@shared/db/schema.js'

const url = process.env.CASINO_LOUNGE_TEST_DATABASE_URL
let database: typeof import('../../db/client.js')
let repo: typeof import('./casinoRepo.js')
let lounge: typeof import('./loungeImagesRepo.js')

test.before(async () => {
  if (!url) return
  assert.match(new URL(url).pathname, /test/i, 'Live Casino tab write tests require an explicitly named test database')
  process.env.DATABASE_URL = url
  database = await import('../../db/client.js')
  repo = await import('./casinoRepo.js')
  lounge = await import('./loungeImagesRepo.js')
})
test.after(async () => { await database?.pool.end() })
type Transaction = Parameters<Parameters<typeof database.db.transaction>[0]>[0]
class FixtureRollback extends Error {}
async function fixture(run: (tx: Transaction, f: Awaited<ReturnType<typeof seed>>) => Promise<void>) {
  try {
    await database.db.transaction(async (tx) => {
      await run(tx, await seed(tx))
      throw new FixtureRollback()
    })
  } catch (error) { if (!(error instanceof FixtureRollback)) throw error }
}
async function seed(tx: Transaction) {
  const tenant = 'live-tab-' + randomUUID().slice(0, 12)
  await tx.insert(schema.whitelabels).values({ id: tenant, name: 'Live tab test', domain: tenant + '.invalid' })
  const [provider] = await tx.insert(schema.casinoApiProviders).values({ key: randomUUID(), name: 'Live tab provider' }).returning()
  const [vendor] = await tx.insert(schema.casinoVendors).values({ slug: randomUUID(), name: 'Live tab vendor' }).returning()
  const [liveGame, casinoGame] = await tx.insert(schema.casinoGames).values((['live_casino', 'casino'] as const).map((mainCategory) => ({
    apiProviderId: provider.id, vendorId: vendor.id, mainCategory, externalId: randomUUID(), name: mainCategory, slug: randomUUID(),
  }))).returning()
  const category = (mainCategory: 'live_casino' | 'casino' | 'slots', name: string, order: number, type: 'general' | 'lounge' = 'general') =>
    ({ tenantId: tenant, mainCategory, type, name, slug: randomUUID(), order })
  const [live1, live2, casino1, slots1, slots2, liveLounge] = await tx.insert(schema.casinoCategories).values([
    category('live_casino', 'Roulette', 1), category('live_casino', 'Blackjack', 2), category('casino', 'Table games', 1),
    category('slots', 'Hot', 1), category('slots', 'New', 2), category('live_casino', 'Casino lounge', 3, 'lounge'),
  ]).returning()
  return { tenant, liveGame, casinoGame, live1, live2, casino1, slots1, slots2, liveLounge }
}
const read = (tx: Transaction, ids: number[]) =>
  tx.select({ id: schema.casinoCategories.id, order: schema.casinoCategories.order, mainCategory: schema.casinoCategories.mainCategory })
    .from(schema.casinoCategories).where(inArray(schema.casinoCategories.id, ids)).orderBy(schema.casinoCategories.order)

test('reordering the Live Casino tab numbers its casino categories with the live ones, on live_casino', { skip: !url }, async () => fixture(async (tx, f) => {
  const result = await repo.reorderCasinoCategoriesDb(f.tenant, 'live_casino', [f.casino1.id, f.live1.id, f.live2.id], tx)
  assert.deepEqual(result, { updated: 3 })
  assert.deepEqual(await read(tx, [f.casino1.id, f.live1.id, f.live2.id]), [
    { id: f.casino1.id, order: 1, mainCategory: 'live_casino' },
    { id: f.live1.id, order: 2, mainCategory: 'live_casino' },
    { id: f.live2.id, order: 3, mainCategory: 'live_casino' },
  ])
}))

test('reordering Slots touches slots categories only and keeps them on slots', { skip: !url }, async () => fixture(async (tx, f) => {
  const result = await repo.reorderCasinoCategoriesDb(f.tenant, 'slots', [f.slots2.id, f.slots1.id, f.casino1.id], tx)
  assert.deepEqual(result, { updated: 2 })
  assert.deepEqual(await read(tx, [f.slots1.id, f.slots2.id]), [
    { id: f.slots2.id, order: 1, mainCategory: 'slots' },
    { id: f.slots1.id, order: 2, mainCategory: 'slots' },
  ])
  const [casino] = await tx.select({ mainCategory: schema.casinoCategories.mainCategory }).from(schema.casinoCategories).where(eq(schema.casinoCategories.id, f.casino1.id))
  assert.equal(casino.mainCategory, 'casino')
}))

test('a Live Casino lounge takes casino games as well as live ones', { skip: !url }, async () => fixture(async (tx, f) => {
  await lounge.saveCasinoLoungeGamesDb(f.tenant, f.liveLounge.id, [f.liveGame.id, f.casinoGame.id], [], tx)
  assert.deepEqual((await lounge.getCasinoLoungeGameImagesDb(f.tenant, f.liveLounge.id, tx)).map((g) => Number(g.gameId)), [f.liveGame.id, f.casinoGame.id])
}))
