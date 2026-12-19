import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as schema from '@shared/db/schema.js'

// The lobby's provider drawer (owner 2026-12-19): a provider with no game on the page is not offered. The Live
// Casino lobby offers vendors with a live game (plus the Casino tab's with includeCasinoTab), the Slots lobby vendors
// with a slot, as getCasinoGamesList reads them; with no lobby the home page's showcase keeps every vendor with a
// game. Same opt-in test database as the Casino Lounge suite; every fixture is rolled back.
const testDatabaseUrl = process.env.CASINO_LOUNGE_TEST_DATABASE_URL
let database: typeof import('../db/client.js')
let repo: typeof import('./userAppRepo.js')

test.before(async () => {
  if (!testDatabaseUrl) return
  assert.match(new URL(testDatabaseUrl).pathname, /test/i, 'Casino provider integration tests require a test database')
  process.env.DATABASE_URL = testDatabaseUrl
  process.env.JWT_SECRET ||= 'casino-providers-integration-test-secret'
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
  const suffix = randomUUID().slice(0, 8)
  const tenant = 'lobby-providers-' + suffix
  await tx.insert(schema.whitelabels).values({ id: tenant, name: 'Casino provider drawer test', domain: tenant + '.invalid' })
  const [provider] = await tx.insert(schema.casinoApiProviders).values({ key: randomUUID(), name: 'Provider drawer aggregator' }).returning()
  /** A vendor named `${label} ${suffix}` with one game in `main`. */
  const vendor = async (label: string, main: Main) => {
    const [v] = await tx.insert(schema.casinoVendors).values({ name: `${label} ${suffix}`, slug: randomUUID() }).returning()
    const id = randomUUID()
    const [g] = await tx.insert(schema.casinoGames).values({ apiProviderId: provider!.id, vendorId: v!.id, mainCategory: main, externalId: id, name: `${label} game`, slug: id }).returning()
    return { vendor: v!, game: g! }
  }
  const category = async (mainCategory: Main) => {
    await tx.insert(schema.casinoCategories).values({ tenantId: tenant, mainCategory, type: 'general', name: `${mainCategory} ${suffix}`, slug: randomUUID(), order: 0 })
  }
  const switchOff = async (gameId: number) => {
    await tx.insert(schema.whitelabelCasinoGameSettings).values({ tenantId: tenant, gameId, enabled: false })
  }
  /** The drawer's vendors that this scenario made, without the suffix. */
  const ours = (rows: Array<{ name: string }>) => rows.map(row => row.name).filter(name => name.endsWith(' ' + suffix)).map(name => name.slice(0, -suffix.length - 1)).sort()
  return { tenant, vendor, category, switchOff, ours }
}

test('each lobby offers only the providers with a game on it; no lobby keeps every provider with a game', { skip: !testDatabaseUrl }, async () => scenario(async f => {
  await f.vendor('Live', 'live_casino')
  await f.vendor('Table', 'casino')
  await f.vendor('Slot', 'slots')
  await f.category('live_casino')
  await f.category('casino')
  await f.category('slots')

  assert.deepEqual(f.ours(await repo.getCasinoProvidersList(f.tenant, { liveOnly: true })), ['Live', 'Table'], 'the Casino tab too, flag or not (owner 2026-12-19)')
  assert.deepEqual(f.ours(await repo.getCasinoProvidersList(f.tenant, { liveOnly: true, includeCasinoTab: true })), ['Live', 'Table'])
  assert.deepEqual(f.ours(await repo.getCasinoProvidersList(f.tenant, { slots: true })), ['Slot'])
  assert.deepEqual(f.ours(await repo.getCasinoProvidersList(f.tenant)), ['Live', 'Slot', 'Table'])
}))

test("a provider whose lobby games are all switched off for the whitelabel is not offered", { skip: !testDatabaseUrl }, async () => scenario(async f => {
  const off = await f.vendor('Off', 'live_casino')
  await f.vendor('Live', 'live_casino')
  await f.category('live_casino')
  await f.switchOff(off.game.id)

  assert.deepEqual(f.ours(await repo.getCasinoProvidersList(f.tenant, { liveOnly: true })), ['Live'])
}))

test('a lobby the whitelabel has no category for shows no games, so it offers no provider', { skip: !testDatabaseUrl }, async () => scenario(async f => {
  await f.vendor('Slot', 'slots')
  await f.vendor('Live', 'live_casino')
  await f.category('live_casino')

  assert.deepEqual(f.ours(await repo.getCasinoProvidersList(f.tenant, { slots: true })), [])
  assert.deepEqual(f.ours(await repo.getCasinoProvidersList(f.tenant, { liveOnly: true })), ['Live'])
}))
