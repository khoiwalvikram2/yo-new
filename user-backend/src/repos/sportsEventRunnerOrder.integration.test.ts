/**
 * The player event page lists a market's runners in the provider's order (sports_runners.sort: 1 home, 2 away,
 * 3 draw), never in whatever order Postgres happens to return the rows. Without an ORDER BY the rows came back in
 * heap or index order, and the hourly ingest rewrites runner rows, so "New Zealand | England" could turn into
 * "England | New Zealand" on the next refresh.
 *
 * Requires DATABASE_URL (run through the QA runner). Makes its own sport, league, event, market and runners, by its
 * own codes, and deletes them afterwards. The runners are inserted so that both heap order and the
 * (market_id, selection_code) index order are the reverse of the sort order.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/sportsEventRunnerOrder.integration.test.ts
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'

const CODE = `vfyog-runorder-${Date.now()}`

let db: (typeof import('../db/client.js'))['db']
let pgPool: (typeof import('../db/client.js'))['pool']
let getSportsEventDetail: (typeof import('./userAppRepo.js'))['getSportsEventDetail']
let sportId = ''
let leagueId = ''
let eventId = ''
let marketId = ''
let singleMarketId = ''

async function rows(query: ReturnType<typeof sql>): Promise<any[]> {
  const result: any = await db.execute(query)
  return Array.isArray(result) ? result : result?.rows ?? []
}

async function insertRunner(market: string, selectionCode: string, name: string, sort: number) {
  await db.execute(sql`INSERT INTO sports_runners (market_id, selection_code, name, sort, status)
    VALUES (${market}, ${selectionCode}, ${name}, ${sort}, 'active')`)
}

describe('getSportsEventDetail runner order', () => {
  before(async () => {
    ;({ db, pool: pgPool } = await import('../db/client.js'))
    ;({ getSportsEventDetail } = await import('./userAppRepo.js'))
    ;[{ id: sportId }] = await rows(sql`INSERT INTO sports (sport_code, key, name, status) VALUES (${CODE}, ${CODE}, ${CODE}, 'active') RETURNING id`)
    ;[{ id: leagueId }] = await rows(sql`INSERT INTO sports_leagues (sport_id, league_code, key, name, status)
      VALUES (${sportId}, ${CODE}, ${CODE}, 'Runner order league', 'active') RETURNING id`)
    ;[{ id: eventId }] = await rows(sql`INSERT INTO sports_events (league_id, event_code, key, name, status, start_time)
      VALUES (${leagueId}, ${CODE}, ${CODE}, 'Home v Away', 'active', now() + interval '1 day') RETURNING id`)
    ;[{ id: marketId }] = await rows(sql`INSERT INTO sports_markets (event_id, market_code, name, type, status)
      VALUES (${eventId}, ${CODE + '-mo'}, 'Match Odds', 'match-odds', 'active') RETURNING id`)
    ;[{ id: singleMarketId }] = await rows(sql`INSERT INTO sports_markets (event_id, market_code, name, type, status)
      VALUES (${eventId}, ${CODE + '-x'}, 'Two at 999', 'match-odds', 'active') RETURNING id`)
    // Inserted in reverse: heap order and selection_code order both give draw, away, home.
    await insertRunner(marketId, 'a-draw', 'The Draw', 3)
    await insertRunner(marketId, 'b-away', 'Away', 2)
    await insertRunner(marketId, 'c-home', 'Home', 1)
    // Same sort: the selection code decides, so the order is still the same every time.
    await insertRunner(singleMarketId, 'z-second', 'Second', 999)
    await insertRunner(singleMarketId, 'm-first', 'First', 999)
  })

  after(async () => {
    try {
      for (const m of [marketId, singleMarketId].filter(Boolean)) await db.execute(sql`DELETE FROM sports_runners WHERE market_id = ${m}`)
      if (eventId) await db.execute(sql`DELETE FROM sports_markets WHERE event_id = ${eventId} AND market_code LIKE ${CODE + '%'}`)
      if (eventId) await db.execute(sql`DELETE FROM sports_events WHERE id = ${eventId} AND event_code = ${CODE}`)
      if (leagueId) await db.execute(sql`DELETE FROM sports_leagues WHERE id = ${leagueId} AND league_code = ${CODE}`)
      if (sportId) await db.execute(sql`DELETE FROM sports WHERE id = ${sportId} AND sport_code = ${CODE}`)
    } finally {
      await pgPool.end()
    }
  })

  it('lists runners by their sort, home first and the draw last', async () => {
    const detail = await getSportsEventDetail(String(eventId), randomUUID())
    const market = detail?.markets.find((m) => m.marketCode === CODE + '-mo')
    assert.deepEqual(market?.runners.map((r) => r.name), ['Home', 'Away', 'The Draw'])
  })

  it('breaks a tie on sort by the selection code', async () => {
    const detail = await getSportsEventDetail(String(eventId), randomUUID())
    const market = detail?.markets.find((m) => m.marketCode === CODE + '-x')
    assert.deepEqual(market?.runners.map((r) => r.name), ['First', 'Second'])
  })
})
