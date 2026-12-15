import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  AUTO_INGEST_FAILURE_RETRY_MS, autoIngestWindowDays, isAutoConfigDue, istDayKey, nextAutoRunAt, runAutoIngestion,
  startsInAutoIngestWindow, type AutoIngestionDeps, type AutoRunSummary,
} from '../autoIngestion.js'
import { NO_ALLOWED_MARKETS_REASON } from '../../../repos/sports/ingestMarketAllowlist.js'

const HOUR = 3600_000
const MINUTE = 60_000
// 2026-12-15 11:30 IST
const NOW = Date.UTC(2026, 11, 15, 6, 0)

describe('auto ingest window (IST)', () => {
  it('is the IST day of the run and the day after', () => {
    assert.deepEqual(autoIngestWindowDays(NOW), ['2026-12-15', '2026-12-16'])
    // 2026-12-16 00:30 IST: still 15 Dec in UTC
    assert.deepEqual(autoIngestWindowDays(Date.UTC(2026, 11, 15, 19, 0)), ['2026-12-16', '2026-12-17'])
    assert.equal(istDayKey(Date.UTC(2026, 11, 31, 18, 30)), '2027-01-01')
  })

  it('takes matches that start today or tomorrow in IST and nothing else', () => {
    assert.equal(startsInAutoIngestWindow('2026-12-14T18:30:00.000Z', NOW), true) // 15 Dec 00:00 IST
    assert.equal(startsInAutoIngestWindow('2026-12-16T18:29:59.000Z', NOW), true) // 16 Dec 23:59:59 IST
    assert.equal(startsInAutoIngestWindow('2026-12-14T18:29:59.000Z', NOW), false) // 14 Dec 23:59:59 IST
    assert.equal(startsInAutoIngestWindow('2026-12-16T18:30:00.000Z', NOW), false) // 17 Dec 00:00 IST
    for (const bad of [null, undefined, '', 'not a date']) assert.equal(startsInAutoIngestWindow(bad, NOW), false)
  })
})

describe('auto config schedule', () => {
  const config = (over: Partial<{ active: boolean; lastRunAt: Date | null; lastRunStatus: string | null; frequencyHours: number }>) =>
    ({ active: true, lastRunAt: null, lastRunStatus: null, frequencyHours: 1, ...over })

  it('runs an active config that never ran, and never an inactive one', () => {
    assert.equal(isAutoConfigDue(config({}), NOW), true)
    assert.equal(isAutoConfigDue(config({ active: false }), NOW), false)
    assert.equal(nextAutoRunAt(config({})), null)
  })

  it('waits the frequency after a run', () => {
    const lastRunAt = new Date(NOW - 59 * MINUTE)
    assert.equal(isAutoConfigDue(config({ lastRunAt, lastRunStatus: 'success' }), NOW), false)
    assert.equal(isAutoConfigDue(config({ lastRunAt: new Date(NOW - HOUR), lastRunStatus: 'success' }), NOW), true)
    assert.equal(nextAutoRunAt(config({ lastRunAt, lastRunStatus: 'success', frequencyHours: 6 }))?.getTime(), lastRunAt.getTime() + 6 * HOUR)
  })

  it('retries a failed run sooner than a long frequency', () => {
    const lastRunAt = new Date(NOW - AUTO_INGEST_FAILURE_RETRY_MS + MINUTE)
    assert.equal(isAutoConfigDue(config({ lastRunAt, lastRunStatus: 'failure', frequencyHours: 24 }), NOW), false)
    assert.equal(isAutoConfigDue(config({ lastRunAt, lastRunStatus: 'failure', frequencyHours: 24 }), NOW + MINUTE), true)
    assert.equal(nextAutoRunAt(config({ lastRunAt, lastRunStatus: 'failure', frequencyHours: 24 }))?.getTime(), lastRunAt.getTime() + AUTO_INGEST_FAILURE_RETRY_MS)
  })
})

type Feed = {
  leagues?: Array<{ id: string; name: string }> | Error
  events: Record<string, Array<{ id: string; name: string; openDate: string }> | Error>
  markets: Record<string, any[] | Error>
}

const matchOdds = (id: string) => ({
  marketId: `mo-${id}`, marketName: 'Match Odds',
  runners: [{ selectionId: 1, runnerName: 'Home', sortPriority: 1 }, { selectionId: 2, runnerName: 'Away', sortPriority: 2 }],
})
const bookmaker = (id: string) => ({
  marketId: `bm-${id}`, marketName: 'Bookmaker 0 Commission', type: 'bookmaker',
  runners: [{ selectionId: 1, runnerName: 'Home' }, { selectionId: 2, runnerName: 'Away' }],
})
const other = (id: string) => ({ marketId: `ou-${id}`, marketName: 'Over/Under 2.5', runners: [] })

function fakeDeps(feed: Feed, sportCode = '4', dbLeagueIds: Record<string, string> = {}) {
  const calls = { listLeagues: [] as string[], listEvents: [] as string[], listMarkets: [] as string[] }
  const saved = { leagues: [] as any[], events: [] as any[], markets: [] as any[], runners: [] as any[] }
  const runs: Array<{ runId: string; whitelabelId: string; sportId: string; summary?: AutoRunSummary }> = []
  const deps: AutoIngestionDeps = {
    now: () => NOW,
    getSportCode: async () => sportCode,
    resolveLeagueCodes: async (values) => [...new Set(values.map((value) => dbLeagueIds[value] ?? value))],
    listLeagues: async (code) => {
      calls.listLeagues.push(code)
      if (feed.leagues instanceof Error) throw feed.leagues
      return (feed.leagues ?? []).map((league) => ({ competition: { id: league.id, name: league.name }, marketCount: 1 }))
    },
    listEvents: async (leagueCode) => {
      calls.listEvents.push(leagueCode)
      const events = feed.events[leagueCode] ?? []
      if (events instanceof Error) throw events
      return events.map((event) => ({ event, marketCount: 1 }))
    },
    listMarkets: async (eventCode) => {
      calls.listMarkets.push(eventCode)
      const markets = feed.markets[eventCode] ?? []
      if (markets instanceof Error) throw markets
      return markets
    },
    upsertLeague: async (input) => { saved.leagues.push(input); return `db-league-${input.leagueCode}` },
    upsertEvent: async (input) => { saved.events.push(input); return `db-event-${input.eventCode}` },
    upsertMarket: async (input) => { saved.markets.push(input); return `db-market-${input.marketCode}` },
    upsertRunner: async (input) => { saved.runners.push(input) },
    startRun: async (whitelabelId, sportId) => { const runId = `run-${runs.length + 1}`; runs.push({ runId, whitelabelId, sportId }); return runId },
    finishRun: async (runId, _whitelabelId, _sportId, summary) => { const run = runs.find((item) => item.runId === runId); if (run) run.summary = summary },
  }
  return { deps, calls, saved, runs }
}

const TODAY = '2026-12-15T14:00:00.000Z' // 19:30 IST 15 Dec
const TOMORROW = '2026-12-16T09:30:00.000Z' // 15:00 IST 16 Dec
const DAY_AFTER = '2026-12-17T09:30:00.000Z' // 15:00 IST 17 Dec

describe('runAutoIngestion', () => {
  it('with no leagues chosen adds today and tomorrow from every league the feed lists', async () => {
    const { deps, calls, saved, runs } = fakeDeps({
      leagues: [{ id: 'L1', name: 'Big Bash League' }, { id: 'L2', name: 'Ranji Trophy' }, { id: 'L3', name: 'Quiet Cup' }],
      events: {
        L1: [{ id: 'E1', name: 'Team A v Team B', openDate: TODAY }, { id: 'E2', name: 'Team C v Team D', openDate: DAY_AFTER }],
        L2: [{ id: 'E3', name: 'Team E v Team F', openDate: TOMORROW }, { id: 'E4', name: 'Team G v Team H', openDate: TOMORROW }],
        L3: [{ id: 'E5', name: 'Team I v Team J', openDate: DAY_AFTER }],
      },
      markets: { E1: [matchOdds('E1'), bookmaker('E1'), other('E1')], E3: [matchOdds('E3')], E4: [other('E4')] },
    })
    const result = await runAutoIngestion(deps, { whitelabelId: 'wl', sportId: 'sport-cricket', leagueCodes: [] })

    assert.deepEqual(calls.listLeagues, ['4'])
    assert.deepEqual(calls.listEvents, ['L1', 'L2', 'L3'])
    // Matches outside the window are never looked at further
    assert.deepEqual(calls.listMarkets, ['E1', 'E3', 'E4'])
    assert.deepEqual(saved.events.map((event) => event.eventCode), ['E1', 'E3'])
    assert.deepEqual(saved.events[0], { leagueId: 'db-league-L1', eventCode: 'E1', key: 'team-a-v-team-b', name: 'Team A v Team B', startTime: TODAY })
    // A league with nothing to add is not created
    assert.deepEqual(saved.leagues.map((league) => [league.leagueCode, league.name, league.sportId]), [['L1', 'Big Bash League', 'sport-cricket'], ['L2', 'Ranji Trophy', 'sport-cricket']])
    assert.deepEqual(saved.markets.map((market) => [market.marketCode, market.type]), [['mo-E1', 'match_odds'], ['bm-E1', 'bookmaker'], ['mo-E3', 'match_odds']])
    assert.equal(saved.runners.length, 6)

    assert.equal(result.success, true)
    assert.equal(result.leaguesUpserted, 2)
    assert.equal(result.eventsUpserted, 2)
    assert.equal(result.marketsUpserted, 3)
    assert.equal(result.runnersUpserted, 6)
    assert.equal(result.skippedMarketsCount, 1)
    assert.equal(result.outsideWindowCount, 2)
    assert.deepEqual(result.skippedEvents, [{ leagueCode: 'L2', leagueName: 'Ranji Trophy', eventCode: 'E4', eventName: 'Team G v Team H', reason: NO_ALLOWED_MARKETS_REASON }])
    assert.match(result.message, /2026-12-15 and 2026-12-16 \(IST\)/)

    assert.equal(runs.length, 1)
    assert.equal(runs[0].summary?.status, 'success')
    assert.equal(runs[0].summary?.eventsAdded, 2)
    assert.equal(runs[0].summary?.skippedEventsCount, 1)
  })

  it('with leagues chosen reads only those leagues, still only today and tomorrow', async () => {
    const { deps, calls, saved } = fakeDeps({
      leagues: [{ id: 'L1', name: 'Big Bash League' }, { id: 'L2', name: 'Ranji Trophy' }],
      events: { L1: [{ id: 'E1', name: 'A v B', openDate: TODAY }], L2: [{ id: 'E3', name: 'E v F', openDate: TOMORROW }, { id: 'E9', name: 'X v Y', openDate: DAY_AFTER }] },
      markets: { E1: [matchOdds('E1')], E3: [matchOdds('E3')] },
    })
    const result = await runAutoIngestion(deps, { whitelabelId: 'wl', sportId: 'sport-cricket', leagueCodes: ['L2'] })
    assert.deepEqual(calls.listEvents, ['L2'])
    assert.deepEqual(saved.events.map((event) => event.eventCode), ['E3'])
    assert.equal(saved.leagues[0].name, 'Ranji Trophy')
    assert.equal(result.outsideWindowCount, 1)
  })

  it('a league saved by its DB id (older configs) is read by its provider code', async () => {
    const { deps, calls, saved } = fakeDeps({
      leagues: [{ id: 'L2', name: 'Ranji Trophy' }],
      events: { L2: [{ id: 'E3', name: 'E v F', openDate: TOMORROW }] },
      markets: { E3: [matchOdds('E3')] },
    }, '4', { '611747ee-85d6-4f3d-ad73-900c834d96f1': 'L2' })
    const result = await runAutoIngestion(deps, { whitelabelId: 'wl', sportId: 'sport-cricket', leagueCodes: ['611747ee-85d6-4f3d-ad73-900c834d96f1', 'L2'] })
    assert.deepEqual(calls.listEvents, ['L2'])
    assert.deepEqual(saved.leagues.map((league) => [league.leagueCode, league.name]), [['L2', 'Ranji Trophy']])
    assert.equal(result.eventsUpserted, 1)
  })

  it('a chosen league keeps its code as name when the league list cannot be read', async () => {
    const { deps, saved } = fakeDeps({ leagues: new Error('gateway down'), events: { L2: [{ id: 'E3', name: 'E v F', openDate: TOMORROW }] }, markets: { E3: [matchOdds('E3')] } })
    const result = await runAutoIngestion(deps, { whitelabelId: 'wl', sportId: 'sport-cricket', leagueCodes: ['L2'] })
    assert.equal(result.success, true)
    assert.equal(saved.leagues[0].name, 'L2')
  })

  it('one league or match failing does not stop the others', async () => {
    const { deps, saved, runs } = fakeDeps({
      leagues: [{ id: 'L1', name: 'One' }, { id: 'L2', name: 'Two' }],
      events: { L1: new Error('timeout'), L2: [{ id: 'E3', name: 'E v F', openDate: TOMORROW }, { id: 'E4', name: 'G v H', openDate: TODAY }] },
      markets: { E3: new Error('timeout'), E4: [matchOdds('E4')] },
    })
    const result = await runAutoIngestion(deps, { whitelabelId: 'wl', sportId: 'sport-cricket', leagueCodes: null })
    assert.equal(result.success, true)
    assert.deepEqual(saved.events.map((event) => event.eventCode), ['E4'])
    assert.deepEqual(result.skippedEvents.map((event) => [event.eventCode, event.reason]), [['E3', 'Markets request failed']])
    assert.match(result.message, /1 league could not be read/)
    assert.equal(runs[0].summary?.status, 'success')
  })

  it('records a failure, without throwing, when no league can be read', async () => {
    const { deps, saved, runs } = fakeDeps({ leagues: new Error('gateway down'), events: {}, markets: {} })
    const result = await runAutoIngestion(deps, { whitelabelId: 'wl', sportId: 'sport-cricket', leagueCodes: [] })
    assert.equal(result.success, false)
    assert.match(result.message, /gateway down/)
    assert.equal(saved.events.length, 0)
    assert.equal(runs[0].summary?.status, 'failure')
    assert.match(String(runs[0].summary?.errorMessage), /gateway down/)
  })

  it('a sport without a provider code cannot run with all leagues', async () => {
    const { deps, calls, runs } = fakeDeps({ leagues: [{ id: 'L1', name: 'One' }], events: {}, markets: {} }, '')
    const result = await runAutoIngestion(deps, { whitelabelId: 'wl', sportId: 'sport-x', leagueCodes: [] })
    assert.equal(result.success, false)
    assert.deepEqual(calls.listLeagues, [])
    assert.equal(runs[0].summary?.status, 'failure')
  })
})
