import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as schema from '@shared/db/schema.js'

// The Casino lobby with includeCasinoTab (user02, owner 2026-12-05): live tables plus the admin's Casino tab,
// live first; without the flag every lobby reads exactly what it read before. Same opt-in test database as the
// Casino Lounge suite; every fixture is rolled back and the application's configured database is never touched.
const testDatabaseUrl = process.env.CASINO_LOUNGE_TEST_DATABASE_URL
let database: typeof import('../db/client.js')
let repo: typeof import('./userAppRepo.js')

test.before(async () => {
  if (!testDatabaseUrl) return
  assert.match(new URL(testDatabaseUrl).pathname, /test/i, 'Casino lobby integration tests require a test database')
  process.env.DATABASE_URL = testDatabaseUrl
  process.env.JWT_SECRET ||= 'casino-lobby-integration-test-secret'
  database = await import('../db/client.js')
  repo = await import('./userAppRepo.js')
})
test.after(async () => { await database?.pool.end() })
test.afterEach(() => mock.restoreAll())

type Transaction = Parameters<Parameters<typeof database.db.transaction>[0]>[0]
class FixtureRollback extends Error {}

async function scenario(run: (fixture: Awaited<ReturnType<typeof seed>>) => Promise<void>) {
  try {
    await database.db.transaction(async tx => {
      const fixture = await seed(tx)
      mock.method(database.db, 'select', tx.select.bind(tx))
      try { await run(fixture) } finally { mock.restoreAll() }
      throw new FixtureRollback()
    })
  } catch (error) { if (!(error instanceof FixtureRollback)) throw error }
}

type Main = 'live_casino' | 'casino' | 'slots'

async function seed(tx: Transaction) {
  const suffix = randomUUID().slice(0, 12)
  const tenant = 'lobby-tabs-' + suffix
  await tx.insert(schema.whitelabels).values({ id: tenant, name: 'Casino lobby tabs test', domain: tenant + '.invalid' })
  const [provider] = await tx.insert(schema.casinoApiProviders).values({ key: randomUUID(), name: 'Lobby tabs provider' }).returning()
  const [vendor] = await tx.insert(schema.casinoVendors).values({ name: 'Lobby tabs ' + randomUUID(), slug: randomUUID() }).returning()
  const game = async (mainCategory: Main, name: string) => {
    const id = randomUUID()
    return (await tx.insert(schema.casinoGames).values({ apiProviderId: provider!.id, vendorId: vendor!.id, mainCategory, externalId: id, name, slug: id }).returning())[0]!
  }
  const category = async (mainCategory: Main, name: string, order: number, type: 'general' | 'lounge' | 'crash' = 'general') =>
    (await tx.insert(schema.casinoCategories).values({ tenantId: tenant, mainCategory, type, name, slug: randomUUID(), order }).returning())[0]!
  const assign = async (categoryId: number, gameId: number, order = 0) => { await tx.insert(schema.casinoCategoryGames).values({ categoryId, gameId, order }) }
  return { tenant, game, category, assign }
}

const names = (rows: Array<{ name: string }>) => rows.map(row => row.name)
const titles = (rows: Array<{ title: string }>) => rows.map(row => row.title).sort()

test('the Casino lobby lists live categories first, then the Casino tab; other lobbies are unchanged', { skip: !testDatabaseUrl }, async () => scenario(async f => {
  // Created out of order on purpose: each tab keeps its own admin order, and live always leads.
  await f.category('casino', 'Crash Games', 1)
  await f.category('live_casino', 'Live Blackjack', 2)
  await f.category('casino', 'Indian Games', 2)
  await f.category('live_casino', 'Live Roulette', 1)
  await f.category('slots', 'Video Slots', 1)
  await f.category('live_casino', 'Casino lounge', 1, 'lounge')

  const read = (args: { liveOnly?: boolean; slotsOnly?: boolean; includeCasinoTab?: boolean }) => repo.getCasinoCategoriesList({ tenant: f.tenant, ...args })
  // The admin has no Casino tab any more (owner 2026-12-19): every panel's Live Casino page reads both, flag or not.
  assert.deepEqual(names(await read({ liveOnly: true })), ['Live Roulette', 'Live Blackjack', 'Crash Games', 'Indian Games'])
  assert.deepEqual(names(await read({ liveOnly: true, includeCasinoTab: true })), ['Live Roulette', 'Live Blackjack', 'Crash Games', 'Indian Games'])
  assert.deepEqual(names(await read({ slotsOnly: true })), ['Video Slots'])
  assert.deepEqual(names(await read({ slotsOnly: true, includeCasinoTab: true })), ['Video Slots'], 'the flag only widens the Live Casino lobby')
}))

test('Casino-tab games reach the Casino lobby, with or without includeCasinoTab, by category and in the totals', { skip: !testDatabaseUrl }, async () => scenario(async f => {
  const roulette = await f.category('live_casino', 'Live Roulette', 1)
  const crash = await f.category('casino', 'Crash Games', 1)
  const slots = await f.category('slots', 'Video Slots', 1)
  const live = await f.game('live_casino', 'Test live table')
  const casino = await f.game('casino', 'Test crash game')
  const slot = await f.game('slots', 'Test slot')
  await f.assign(roulette.id, live.id)
  await f.assign(crash.id, casino.id)
  await f.assign(slots.id, slot.id)

  const read = (args: Partial<Parameters<typeof repo.getCasinoGamesList>[0]>) => repo.getCasinoGamesList({ tenant: f.tenant, ...args })
  assert.deepEqual(titles(await read({ liveOnly: true })), ['Test crash game', 'Test live table'], 'without the flag too (owner 2026-12-19)')
  const lobby = await read({ liveOnly: true, includeCasinoTab: true })
  assert.deepEqual(titles(lobby), ['Test crash game', 'Test live table'])
  assert.equal(lobby.total, 2, 'the lobby total counts both tabs')
  assert.deepEqual(titles(await read({ liveOnly: true, includeCasinoTab: true, category: 'Crash Games' })), ['Test crash game'])
  assert.deepEqual(titles(await read({ liveOnly: true, includeCasinoTab: true, category: 'Live Roulette' })), ['Test live table'])
  assert.deepEqual(titles(await read({ liveOnly: true, includeCasinoTab: true, search: 'crash' })), ['Test crash game'], 'lobby search finds Casino-tab games')
  assert.deepEqual(titles(await read({ slots: true })), ['Test slot'])
  assert.deepEqual(titles(await read({ slots: true, includeCasinoTab: true })), ['Test slot'])
}))

test('a Casino-tab category opens the Casino lobby even with no live category, flag or not', { skip: !testDatabaseUrl }, async () => scenario(async f => {
  const crash = await f.category('casino', 'Crash Games', 1)
  const casino = await f.game('casino', 'Test crash game')
  await f.assign(crash.id, casino.id)
  assert.deepEqual(titles(await repo.getCasinoGamesList({ tenant: f.tenant, liveOnly: true })), ['Test crash game'])
  assert.deepEqual(titles(await repo.getCasinoGamesList({ tenant: f.tenant, liveOnly: true, includeCasinoTab: true })), ['Test crash game'])
}))

test('a name used in both tabs resolves to the live category', { skip: !testDatabaseUrl }, async () => scenario(async f => {
  // The casino-tab row is created first, so only the live-first order can pick the live one.
  const casinoSide = await f.category('casino', 'Roulette', 1)
  const liveSide = await f.category('live_casino', 'Roulette', 1)
  const casino = await f.game('casino', 'Test RNG roulette')
  const live = await f.game('live_casino', 'Test live roulette')
  await f.assign(casinoSide.id, casino.id)
  await f.assign(liveSide.id, live.id)
  assert.deepEqual(titles(await repo.getCasinoGamesList({ tenant: f.tenant, liveOnly: true, includeCasinoTab: true, category: 'Roulette' })), ['Test live roulette'])
}))

test('a Crash Zone category stays off every lobby; the home page reads it by type, and an unknown name matches nothing', { skip: !testDatabaseUrl }, async () => scenario(async f => {
  const zone = await f.category('casino', 'Crash Zone', 1, 'crash')
  const rocket = await f.game('casino', 'Test rocket')
  await f.assign(zone.id, rocket.id)
  assert.deepEqual(names(await repo.getCasinoCategoriesList({ tenant: f.tenant, liveOnly: true, includeCasinoTab: true })), [])
  // No other Casino-tab category: a crash category alone must not open the lobby.
  assert.deepEqual(titles(await repo.getCasinoGamesList({ tenant: f.tenant, liveOnly: true, includeCasinoTab: true })), [])
  assert.deepEqual(titles(await repo.getCasinoGamesList({ tenant: f.tenant, categoryType: 'CRASH' })), ['Test rocket'])
  assert.deepEqual(titles(await repo.getCasinoGamesList({ tenant: f.tenant, category: 'crash-games' })), [], 'no such category and no such main category')
}))

// Owner 2026-12-28 (user02): "har category me live casino wale game pehle, uske baad table game". Only user02 asks
// with liveFirst; every other caller keeps the admin's order alone.
test('liveFirst: live tables lead in a category and in All, each group in the admin order, across pages', { skip: !testDatabaseUrl }, async () => scenario(async f => {
  const poker = await f.category('casino', 'Poker', 1)
  const tableOne = await f.game('casino', 'Table one'), tableTwo = await f.game('casino', 'Table two')
  const liveOne = await f.game('live_casino', 'Live one'), liveTwo = await f.game('live_casino', 'Live two')
  await f.assign(poker.id, tableOne.id, 0)
  await f.assign(poker.id, liveTwo.id, 1)
  await f.assign(poker.id, tableTwo.id, 2)
  await f.assign(poker.id, liveOne.id, 3)
  const read = (args: Partial<Parameters<typeof repo.getCasinoGamesList>[0]>) => repo.getCasinoGamesList({ tenant: f.tenant, liveOnly: true, includeCasinoTab: true, ...args })
  const inOrder = (rows: Array<{ title: string }>) => rows.map(row => row.title)

  assert.deepEqual(inOrder(await read({ category: 'Poker' })), ['Table one', 'Live two', 'Table two', 'Live one'], 'no flag: the admin order')
  assert.deepEqual(inOrder(await read({ category: 'Poker', liveFirst: true })), ['Live two', 'Live one', 'Table one', 'Table two'])
  const first = await read({ category: 'Poker', liveFirst: true, limit: 3 }), second = await read({ category: 'Poker', liveFirst: true, limit: 3, page: 2 })
  assert.deepEqual([...inOrder(first), ...inOrder(second)], ['Live two', 'Live one', 'Table one', 'Table two'], 'pages follow the same order')
  assert.equal(first.total, 4)
  assert.deepEqual(inOrder(await read({})), ['Table one', 'Table two', 'Live one', 'Live two'], 'All, no flag: by game id')
  assert.deepEqual(inOrder(await read({ liveFirst: true })), ['Live one', 'Live two', 'Table one', 'Table two'], 'All: live tables lead too')
}))
