import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  EVENT_AUTO_CLOSE_GRACE_MS, EventAutoCloseMemory, PROVIDER_STATUS_CHECKS_PER_CYCLE, PROVIDER_STATUS_RECHECK_MS,
  combineSnapshots, eventCloseDecision, runEventAutoCloseCycle, type EventAutoCloseDependencies, type MatchOddsSnapshot,
} from '../sportsEventAutoClose.js'
import type { EventAutoCloseCandidate } from '../../../repos/sports/sportsEventAutoCloseRepo.js'

const HOUR = 3600_000
const MINUTE = 60_000
const NOW = 1_800_000_000_000
const startedHoursAgo = (hours: number) => new Date(NOW - hours * HOUR)
const decide = (snapshot: MatchOddsSnapshot, listedByProvider: boolean | null, providerStatus?: string | null, feedHealthy = true) =>
  eventCloseDecision({ snapshot, listedByProvider, providerStatus, feedHealthy })
const FINISHED_CLOSED = { state: 'finished', reason: 'match_odds_closed' }
const FINISHED_LEFT = { state: 'finished', reason: 'left_provider_feed' }

describe('eventCloseDecision', () => {
  it('tradable Match Odds always keep the event', () => {
    for (const listed of [true, false, null]) assert.deepEqual(decide('open', listed, 'SUPERCLOSED'), { state: 'live' })
  })

  it('Match Odds closed in the snapshot or by the provider finish the event, listed or not', () => {
    for (const listed of [true, false, null]) {
      for (const feed of [true, false]) {
        assert.deepEqual(decide('closed', listed, undefined, feed), FINISHED_CLOSED)
        for (const status of ['SUPERCLOSED', 'SETTLED', 'SHOWRESULT', 'VOID', ' closed ']) {
          assert.deepEqual(decide('suspended', listed, status, feed), FINISHED_CLOSED)
          assert.deepEqual(decide('unavailable', listed, status, feed), FINISHED_CLOSED)
        }
      }
    }
  })

  it('a listed event, or a suspended one listed or not, stays until the provider gives a final status', () => {
    for (const snapshot of ['suspended', 'unavailable', 'none', 'unknown'] as const) {
      for (const status of ['SUSPENDED', 'OPEN', null, undefined]) assert.deepEqual(decide(snapshot, true, status), { state: 'live' })
    }
    for (const listed of [false, null]) {
      for (const status of ['SUSPENDED', 'OPEN', null, undefined]) assert.deepEqual(decide('suspended', listed, status), { state: 'live' })
    }
  })

  it('an event that left the provider list closes when the provider has no Match Odds data for it and the feed is healthy', () => {
    assert.deepEqual(decide('unavailable', false), FINISHED_LEFT)
    assert.deepEqual(decide('none', false), FINISHED_LEFT)
  })

  it('unreadable signals or an unhealthy feed decide nothing', () => {
    assert.deepEqual(decide('unavailable', false, null, false), { state: 'unknown' })
    assert.deepEqual(decide('none', false, undefined, false), { state: 'unknown' })
    assert.deepEqual(decide('unknown', false), { state: 'unknown' })
    assert.deepEqual(decide('unavailable', null), { state: 'unknown' })
  })
})

describe('combineSnapshots', () => {
  it('any tradable market keeps the event live; closed only without live or suspended markets', () => {
    assert.equal(combineSnapshots([]), 'none')
    assert.equal(combineSnapshots(['closed', 'open']), 'open')
    assert.equal(combineSnapshots(['closed', 'suspended']), 'suspended', 'an old closed market cannot close a live replacement')
    assert.equal(combineSnapshots(['closed', 'unknown']), 'unknown')
    assert.equal(combineSnapshots(['closed', 'unavailable']), 'closed')
    assert.equal(combineSnapshots(['unavailable', 'unavailable']), 'unavailable')
  })
})

describe('EventAutoCloseMemory', () => {
  it('needs three finished checks spanning the grace period', () => {
    const memory = new EventAutoCloseMemory()
    assert.equal(memory.observe('e1', 'finished', NOW), false)
    assert.equal(memory.observe('e1', 'finished', NOW + 2 * MINUTE), false)
    assert.equal(memory.observe('e1', 'finished', NOW + 4 * MINUTE), false, 'three checks but under 5 minutes')
    assert.equal(memory.observe('e1', 'finished', NOW + 6 * MINUTE), true)
    assert.equal(memory.observe('e2', 'finished', NOW), false)
    assert.equal(memory.observe('e2', 'finished', NOW + EVENT_AUTO_CLOSE_GRACE_MS), false, 'only two checks')
  })

  it('a live check restarts the wait; an unknown one neither advances nor restarts it', () => {
    const memory = new EventAutoCloseMemory()
    memory.observe('e1', 'finished', NOW)
    memory.observe('e1', 'unknown', NOW + 2 * MINUTE)
    memory.observe('e1', 'finished', NOW + 4 * MINUTE)
    assert.equal(memory.observe('e1', 'finished', NOW + 6 * MINUTE), true)
    memory.observe('e2', 'finished', NOW)
    memory.observe('e2', 'finished', NOW + 2 * MINUTE)
    memory.observe('e2', 'live', NOW + 4 * MINUTE)
    memory.observe('e2', 'finished', NOW + 6 * MINUTE)
    memory.observe('e2', 'finished', NOW + 8 * MINUTE)
    assert.equal(memory.observe('e2', 'finished', NOW + 10 * MINUTE), false, 'restarted at minute 6')
    assert.equal(memory.observe('e2', 'finished', NOW + 12 * MINUTE), true)
  })

  it('rations provider lookups; a terminal status is never looked up again', () => {
    const memory = new EventAutoCloseMemory()
    assert.equal(memory.providerCheckDue('e1', NOW), true)
    memory.recordProviderStatus('e1', 'SUSPENDED', NOW)
    assert.equal(memory.providerCheckDue('e1', NOW + PROVIDER_STATUS_RECHECK_MS - 1), false)
    assert.equal(memory.providerCheckDue('e1', NOW + PROVIDER_STATUS_RECHECK_MS), true)
    memory.recordProviderStatus('e1', 'SUPERCLOSED', NOW)
    assert.equal(memory.providerCheckDue('e1', NOW + 100 * HOUR), false)
  })

  it('drops events that are no longer candidates', () => {
    const memory = new EventAutoCloseMemory()
    memory.observe('e1', 'finished', NOW)
    memory.observe('e1', 'finished', NOW + 2 * MINUTE)
    memory.recordProviderStatus('e1', 'SUPERCLOSED', NOW)
    memory.retain(new Set())
    assert.equal(memory.observe('e1', 'finished', NOW + EVENT_AUTO_CLOSE_GRACE_MS), false)
    assert.equal(memory.providerStatus('e1'), undefined)
  })
})

describe('runEventAutoCloseCycle', () => {
  const candidate = (eventId: string, leagueCode: string, codes: string[], hoursAgo = 3, sportCode = '4'): EventAutoCloseCandidate =>
    ({ eventId, eventCode: `code-${eventId}`, leagueCode, sportCode, startTime: startedHoursAgo(hoursAgo), matchOddsCodes: codes })

  function fixture(options: {
    candidates: EventAutoCloseCandidate[]
    leagues?: Record<string, string[] | Error>
    listed?: Record<string, string[] | Error>
    snapshots?: Record<string, MatchOddsSnapshot> | Error
    provider?: Record<string, string | null>
    feedHealthy?: boolean
  }) {
    let time = NOW
    let feed = options.feedHealthy ?? true
    const closed: string[] = []
    const providerCalls: string[] = []
    const leagueCalls: string[] = []
    let pauses = 0
    const deps: EventAutoCloseDependencies = {
      listCandidates: async () => options.candidates.filter((item) => !closed.includes(item.eventId)),
      feedHealthy: async () => feed,
      listSportLeagueCodes: async (sportCode) => {
        const leagues = options.leagues?.[sportCode] ?? Object.keys(options.listed ?? {})
        if (leagues instanceof Error) throw leagues
        return new Set(leagues)
      },
      listLeagueEventCodes: async (leagueCode) => {
        leagueCalls.push(leagueCode)
        const listed = options.listed?.[leagueCode] ?? []
        if (listed instanceof Error) throw listed
        return new Set(listed)
      },
      matchOddsSnapshots: async (codes) => {
        if (options.snapshots instanceof Error) throw options.snapshots
        const known = options.snapshots as Record<string, MatchOddsSnapshot> | undefined
        return new Map(codes.map((code) => [code, known?.[code] ?? 'suspended']))
      },
      providerMarketStatus: async (_eventCode, marketCode) => { providerCalls.push(marketCode); return options.provider?.[marketCode] ?? null },
      pause: async () => { pauses++ },
      close: async (item) => { closed.push(item.eventId); return true },
      now: () => time,
      stopped: () => false,
    }
    const memory = new EventAutoCloseMemory()
    /** Run cycles 2 minutes apart, like the worker. */
    const run = async (cycles: number) => {
      const stats = []
      for (let i = 0; i < cycles; i++) {
        stats.push(await runEventAutoCloseCycle(deps, memory))
        time += 2 * MINUTE
      }
      return stats
    }
    return { closed, providerCalls, leagueCalls, run, pauses: () => pauses, setFeed: (healthy: boolean) => { feed = healthy } }
  }

  it('closes finished events about 6 minutes after first seeing them and keeps live or merely suspended ones', async () => {
    const f = fixture({
      candidates: [
        candidate('closedSnap', 'L1', ['mo1']), candidate('live', 'L1', ['mo2']),
        candidate('superclosed', 'L1', ['mo3']), candidate('onBreak', 'L1', ['mo4']),
        candidate('gone', 'L2', ['mo5']), candidate('noMarket', 'L2', []),
      ],
      leagues: { 4: ['L1', 'L2'] },
      listed: { L1: ['code-closedSnap', 'code-live', 'code-superclosed', 'code-onBreak'], L2: [] },
      snapshots: { mo1: 'closed', mo2: 'open', mo3: 'suspended', mo4: 'suspended', mo5: 'unavailable' },
      provider: { mo3: 'SUPERCLOSED', mo4: 'SUSPENDED' },
    })
    const [first, , third, fourth] = await f.run(4)
    assert.deepEqual({ ...first, errors: undefined }, { candidates: 6, finished: 4, providerChecks: 2, closed: 0, errors: undefined })
    assert.equal(f.pauses(), 1, 'the provider gate gets a pause between lookups')
    assert.equal(third.closed, 0, 'minute 4: not yet')
    assert.equal(fourth.closed, 4, 'minute 6')
    assert.deepEqual(f.closed.sort(), ['closedSnap', 'gone', 'noMarket', 'superclosed'])
    assert.deepEqual(f.providerCalls.sort(), ['mo3', 'mo4', 'mo4'], 'terminal status is not looked up again; tradable ones never')
  })

  it('a replaced Match Odds market cannot close a live event', async () => {
    const f = fixture({
      candidates: [candidate('replaced', 'L1', ['new', 'old'])],
      listed: { L1: ['code-replaced'] }, snapshots: { new: 'open', old: 'closed' },
    })
    assert.equal((await f.run(5)).reduce((sum, stats) => sum + stats.finished, 0), 0)
  })

  it('a suspended match missing from the list is never closed on age, only on a final provider status', async () => {
    const f = fixture({
      candidates: [candidate('rainTestDay3', 'L1', ['mo1'], 100), candidate('ended', 'L1', ['mo2'], 100)],
      listed: { L1: [] }, snapshots: { mo1: 'suspended', mo2: 'suspended' }, provider: { mo1: 'SUSPENDED', mo2: 'CLOSED' },
    })
    await f.run(20)
    assert.deepEqual(f.closed, ['ended'])
  })

  it('an unhealthy feed closes nothing on list absence', async () => {
    const f = fixture({
      candidates: [candidate('gone', 'L1', ['mo1'])], listed: { L1: [] }, snapshots: { mo1: 'unavailable' }, feedHealthy: false,
    })
    await f.run(10)
    assert.deepEqual(f.closed, [])
    f.setFeed(true)
    await f.run(3)
    assert.deepEqual(f.closed, [], 'the wait starts with the first healthy check')
    await f.run(1)
    assert.deepEqual(f.closed, ['gone'])
  })

  it('an empty league list for the whole sport is treated as unreadable', async () => {
    const f = fixture({
      candidates: [candidate('e1', 'L1', ['mo1']), candidate('e2', 'L2', [])],
      leagues: { 4: [] }, snapshots: { mo1: 'unavailable' },
    })
    await f.run(5)
    assert.deepEqual(f.closed, [])
    assert.deepEqual(f.leagueCalls, [], 'no per-league calls when the sport list is empty')
  })

  it('a league without listed events counts as left, without calling the gateway for it', async () => {
    const f = fixture({ candidates: [candidate('e1', 'OLD', [])], leagues: { 4: ['L1'] }, listed: { L1: ['x'] } })
    await f.run(4)
    assert.deepEqual(f.closed, ['e1'])
    assert.deepEqual(f.leagueCalls, [])
  })

  it('never spends more than the provider budget per cycle, oldest lookups first', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    const f = fixture({ candidates: ids.map((id) => candidate(id, 'L1', [`mo-${id}`])), listed: { L1: ids.map((id) => `code-${id}`) } })
    await f.run(1)
    assert.equal(f.providerCalls.length, PROVIDER_STATUS_CHECKS_PER_CYCLE)
    await f.run(1)
    assert.equal(f.providerCalls.length, 2 * PROVIDER_STATUS_CHECKS_PER_CYCLE)
    assert.equal(new Set(f.providerCalls).size, 2 * PROVIDER_STATUS_CHECKS_PER_CYCLE)
  })

  it('unreadable lists or snapshots never close anything, however old the event', async () => {
    const cases = [
      { leagues: { 4: new Error('gateway down') } },
      { listed: { L1: new Error('gateway down') } },
      { snapshots: new Error('gateway down') },
    ]
    for (const broken of cases) {
      const f = fixture({ candidates: [candidate('e1', 'L1', ['mo1'], 500)], leagues: { 4: ['L1'] }, listed: { L1: [] }, ...broken })
      const stats = await f.run(6)
      assert.equal(stats.reduce((sum, item) => sum + item.finished, 0), 0)
      assert.deepEqual(f.closed, [])
      assert.match(stats[0].errors[0], /gateway down/)
    }
  })
})
