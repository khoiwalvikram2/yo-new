/**
 * sports_markets.provider_market_code (migration 0029) for fancy markets, through the placeFancyBet resolver the
 * player sites call and the real placeSportsBetForUser:
 *
 *   - a fancy market created at bet time records the feed gateway's line id (the leg's selectionId, the `id` of the
 *     /get-fancy-markets line), while its market_code keeps the f-<event>-<line> format;
 *   - an existing fancy market without one (rows from before 0029) is filled in;
 *   - a different value already there is kept, never overwritten;
 *   - a leg whose live line was matched only by name (the selection id is not a live line id) records nothing.
 *
 * The live fancy feed is answered by a fetch stub in the gateway's /get-fancy-markets shape. Each placement passes
 * every check (odds, size, balance) and is then refused by the player's own stake limit, right before the placement
 * transaction, so no bet is written and no post-placement work (risk, Redis bet events) runs. The provider code is
 * recorded during the fancy odds check, before that point.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts), inside a transaction that
 * is always rolled back.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/userApp/services/fancyProviderMarketCode.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { userAppMutationResolvers } = await import('../resolvers/mutations.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const LIMIT_REFUSAL = 'Single bet stake exceeds your configured limit of 50'

// Lines as GET /get-fancy-markets?event_id=<event_code> returns them (shape seen live on 2026-12-13).
const feed = [
  { id: '3410357', name: '15 Over IND', b1: 99, bs1: 100, l1: 98, ls1: 100, status1: '', priority: 2, type: 'fancy', exMarketId: '8de19135227fde72643202bff2c91f09' },
  { id: '3410358', name: '20 Over IND', b1: 129, bs1: 100, l1: 128, ls1: 100, status1: '', priority: 3, type: 'fancy', exMarketId: '7cd43535268610ceb9aa6aaefd4277cf' },
  { id: '3410364', name: '50 Over IND', b1: 353, bs1: 100, l1: 350, ls1: 100, status1: '', priority: 4, type: 'fancy', exMarketId: 'b284640f07e792ad4ea760894c2cd16a' },
]

async function cricketEvent(tx: any) {
  const code = 'fpc-' + randomUUID()
  const [sport] = await tx.insert(t.sportsTable).values({ sportCode: code, key: code, name: 'Fancy provider code QA sport' }).returning()
  const [league] = await tx.insert(t.sportsLeaguesTable).values({ sportId: sport.id, leagueCode: code, key: code, name: 'Fancy provider code QA league' }).returning()
  const [event] = await tx.insert(t.sportsEventsTable).values({ leagueId: league.id, eventCode: code, key: code, name: 'Fancy provider code QA event' }).returning()
  return { sport, league, event }
}
type Event = Awaited<ReturnType<typeof cricketEvent>>

/** Stubs the live feed and returns the URLs it was asked for. */
function stubFeed() {
  const urls: string[] = []
  mock.method(globalThis, 'fetch', async (url: unknown) => {
    urls.push(String(url))
    return new Response(JSON.stringify(feed), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  return urls
}

/** The arguments user / user01 / user02 send to placeFancyBet for a fancy line (back at the line's YES run). */
function fancyArgs(e: Event, line: { id: string; name: string; b1: number; bs1: number }) {
  return {
    stake: 100,
    selectionType: 'back',
    odds: String(line.b1),
    selection: line.name,
    marketType: 'fancy',
    marketId: `fancy-${e.event.id}`,
    marketCode: e.event.eventCode,
    selectionId: line.id,
    odds_size: line.bs1,
    eventId: e.event.id,
    leagueId: e.league.id,
    sportId: e.sport.id,
  }
}

async function fancyMarket(tx: any, e: Event, marketCode: string) {
  const [row] = await tx.select().from(t.sportsMarketsTable)
    .where(and(eq(t.sportsMarketsTable.eventId, e.event.id), eq(t.sportsMarketsTable.marketCode, marketCode)))
  return row
}

async function setup(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  // Refuses each placement after every check passed, before the placement transaction.
  await tx.insert(t.playerLimits).values({ tenant: f.tenant, userId: player.id, maxBetSports: '50' })
  const e = await cricketEvent(tx)
  const prefix = e.event.id.substring(0, 8)
  routeDbToTransaction(mock, db, tx)
  const ctx: any = { auth: { userId: player.id, tenant: f.tenant, requestTenant: f.tenant } }
  const place = (args: any) => userAppMutationResolvers.placeFancyBet(null, args, ctx)
  return { f, player, e, prefix, place }
}

test('a fancy market created at bet time records the gateway line id; one from before 0029 is filled in', async () => {
  await rollback(db, async (tx) => {
    const { player, e, prefix, place } = await setup(tx)
    // A fancy market from before migration 0029: same market_code format, no provider code.
    await tx.insert(t.sportsMarketsTable).values({ eventId: e.event.id, marketCode: `f-${prefix}-3410358`, name: '20 Over IND', type: 'fancy' })
    const urls = stubFeed()

    const created = await place(fancyArgs(e, feed[0]))
    assert.deepEqual(created.meta, { code: 400, message: LIMIT_REFUSAL }, 'every check before the placement transaction passed')
    assert.match(urls[0] ?? '', new RegExp(`/get-fancy-markets\\?event_id=${e.event.eventCode}$`))
    const market = await fancyMarket(tx, e, `f-${prefix}-3410357`)
    assert.ok(market, 'the market is created at bet time with the unchanged market_code format')
    assert.equal(market.type, 'fancy')
    assert.equal(market.providerMarketCode, '3410357', 'the line id /get-market-results looks the market up by')

    const filled = await place(fancyArgs(e, feed[1]))
    assert.deepEqual(filled.meta, { code: 400, message: LIMIT_REFUSAL })
    assert.equal((await fancyMarket(tx, e, `f-${prefix}-3410358`)).providerMarketCode, '3410358', 'the old row is filled in')

    // A second bet on the same line leaves it as it is.
    await place(fancyArgs(e, feed[0]))
    assert.equal((await fancyMarket(tx, e, `f-${prefix}-3410357`)).providerMarketCode, '3410357')

    assert.equal((await tx.select().from(t.sportsBets).where(eq(t.sportsBets.userId, player.id))).length, 0, 'nothing was placed')
    mock.restoreAll()
  })
})

test('a different provider code already on the market is never overwritten', async () => {
  await rollback(db, async (tx) => {
    const { e, prefix, place } = await setup(tx)
    // '3410.364' sanitizes to the same market_code as '3410364'.
    await tx.insert(t.sportsMarketsTable).values({ eventId: e.event.id, marketCode: `f-${prefix}-3410364`, providerMarketCode: '3410.364', name: '50 Over IND', type: 'fancy' })
    stubFeed()
    const warned: unknown[][] = []
    mock.method(console, 'warn', (...args: unknown[]) => { warned.push(args) })

    const res = await place(fancyArgs(e, feed[2]))
    assert.deepEqual(res.meta, { code: 400, message: LIMIT_REFUSAL }, 'the bet itself is not refused for it')
    assert.equal((await fancyMarket(tx, e, `f-${prefix}-3410364`)).providerMarketCode, '3410.364')
    assert.equal(warned.length, 1, 'the conflict is logged')
    assert.deepEqual((warned[0]?.[1] as any)?.stored, '3410.364')
    mock.restoreAll()
  })
})

test('a leg priced by the line name, not its id, records no provider code', async () => {
  await rollback(db, async (tx) => {
    const { e, prefix, place } = await setup(tx)
    stubFeed()
    // 7777777 is no live line: fetchFancyOdds falls back to the name and prices '15 Over IND' (3410357).
    const res = await place({ ...fancyArgs(e, feed[0]), selectionId: '7777777' })
    assert.deepEqual(res.meta, { code: 400, message: LIMIT_REFUSAL })
    const market = await fancyMarket(tx, e, `f-${prefix}-7777777`)
    assert.ok(market, 'the market is still created, as before')
    assert.equal(market.providerMarketCode, null, 'neither 7777777 nor 3410357 is recorded: settled by hand')
    mock.restoreAll()
  })
})
