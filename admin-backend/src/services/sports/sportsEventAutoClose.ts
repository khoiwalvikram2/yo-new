/**
 * Sports event auto-close (ported by intent from the gw platform, 2026-12-15): a finished match leaves the player
 * sites' lists once the provider says it is over and it has no open bets. The worker is sportsEventAutoCloseWorker.ts.
 */
import type { EventAutoCloseCandidate } from '@src/repos/sports/sportsEventAutoCloseRepo.js'

/** Provider Match Odds statuses that only a finished (or abandoned) market reaches. */
export const TERMINAL_MARKET_STATUSES: ReadonlySet<string> = new Set(['CLOSED', 'SUPERCLOSED', 'SHOWRESULT', 'SETTLED', 'VOID'])

/** A finished match must stay finished (and free of open bets) this long before it is closed... */
export const EVENT_AUTO_CLOSE_GRACE_MS = 5 * 60_000
/** ...and be seen finished on at least this many checks, with no check in between saying it may still be on. */
export const EVENT_AUTO_CLOSE_MIN_FINISHED_CHECKS = 3
/**
 * Provider result lookups each cost one call on the gateway's shared ~1 call/s provider gate (also used by bet
 * validation and automatic results), so they are rationed per cycle and per event.
 */
export const PROVIDER_STATUS_CHECKS_PER_CYCLE = 2
export const PROVIDER_STATUS_RECHECK_MS = 5 * 60_000

/**
 * Match Odds as the gateway's socket-fed snapshot shows it.
 * - suspended: real provider data that is not tradable now (a break, rain, or a provider-final status such as
 *   SUPERCLOSED/SETTLED, which the snapshot does not keep)
 * - unavailable: the gateway has no current data for the market (placeholder)
 * - none: the event has no Match Odds market in our DB; unknown: the snapshot could not be read
 */
export type MatchOddsSnapshot = 'open' | 'closed' | 'suspended' | 'unavailable' | 'none' | 'unknown'

export type EventFinishReason = 'match_odds_closed' | 'left_provider_feed'

const isTerminal = (status: string | null | undefined) =>
  typeof status === 'string' && TERMINAL_MARKET_STATUSES.has(status.trim().toUpperCase())

/** One state for an event with several Match Odds markets: any tradable market keeps it live. */
export function combineSnapshots(states: readonly MatchOddsSnapshot[]): MatchOddsSnapshot {
  if (!states.length) return 'none'
  for (const kind of ['open', 'suspended', 'unknown'] as const) if (states.includes(kind)) return kind
  return states.includes('closed') ? 'closed' : 'unavailable'
}

/**
 * finished: the provider says the match is over. live: something says it may still be on (restart the wait).
 * unknown: the signals could not be read this cycle (neither advance nor restart the wait).
 */
export type EventCloseDecision =
  | { state: 'finished'; reason: EventFinishReason }
  | { state: 'live' }
  | { state: 'unknown' }

const LIVE: EventCloseDecision = { state: 'live' }
const UNKNOWN: EventCloseDecision = { state: 'unknown' }

/**
 * Is this started event over? Only provider end signals count, never its age:
 * - the provider closed the Match Odds market (snapshot CLOSED, or a final raw status such as SUPERCLOSED), or
 * - the provider dropped the event from its list (completed events leave it) and has no Match Odds data for it,
 *   while its live feed is healthy.
 * A suspended market (break, rain) keeps the event until the provider gives a final status, however long it takes.
 */
export function eventCloseDecision(input: {
  snapshot: MatchOddsSnapshot
  /** null when the provider event list could not be trusted this cycle */
  listedByProvider: boolean | null
  /** Raw provider status from a (rationed) results lookup, when one was made */
  providerStatus?: string | null
  /** The gateway's provider socket feed is connected */
  feedHealthy: boolean
}): EventCloseDecision {
  const { snapshot } = input
  if (snapshot === 'open') return LIVE
  if (snapshot === 'closed' || isTerminal(input.providerStatus)) return { state: 'finished', reason: 'match_odds_closed' }
  if (input.listedByProvider === true || snapshot === 'suspended') return LIVE
  if (input.listedByProvider === null || snapshot === 'unknown' || !input.feedHealthy) return UNKNOWN
  return { state: 'finished', reason: 'left_provider_feed' } // unlisted, and Match Odds 'unavailable' or 'none'
}

/**
 * What the worker remembers between cycles (a restart only delays closing):
 * when each event was first seen finished, and the last rationed provider status lookup.
 */
export class EventAutoCloseMemory {
  private readonly finishedSince = new Map<string, { since: number; checks: number }>()
  private readonly providerChecks = new Map<string, { status: string | null | undefined; checkedAt: number }>()
  constructor(private readonly graceMs = EVENT_AUTO_CLOSE_GRACE_MS) {}

  /**
   * True once the event has been seen finished for the whole grace period on enough checks, with no 'live' check
   * in between ('live' restarts the wait; 'unknown' leaves it as it is).
   */
  observe(eventId: string, state: EventCloseDecision['state'], now: number): boolean {
    if (state === 'live') {
      this.finishedSince.delete(eventId)
      return false
    }
    if (state === 'unknown') return false
    const seen = this.finishedSince.get(eventId) ?? { since: now, checks: 0 }
    seen.checks++
    this.finishedSince.set(eventId, seen)
    return seen.checks >= EVENT_AUTO_CLOSE_MIN_FINISHED_CHECKS && now - seen.since >= this.graceMs
  }

  providerStatus(eventId: string) { return this.providerChecks.get(eventId)?.status }
  /** A terminal status is final; anything else may be looked up again after the recheck interval. */
  providerCheckDue(eventId: string, now: number) {
    const check = this.providerChecks.get(eventId)
    return !check || (!isTerminal(check.status) && now - check.checkedAt >= PROVIDER_STATUS_RECHECK_MS)
  }
  lastProviderCheck(eventId: string) { return this.providerChecks.get(eventId)?.checkedAt ?? 0 }
  recordProviderStatus(eventId: string, status: string | null | undefined, now: number) {
    this.providerChecks.set(eventId, { status, checkedAt: now })
  }

  forget(eventId: string) {
    this.finishedSince.delete(eventId)
    this.providerChecks.delete(eventId)
  }
  retain(eventIds: ReadonlySet<string>) {
    for (const id of this.finishedSince.keys()) if (!eventIds.has(id)) this.finishedSince.delete(id)
    for (const id of this.providerChecks.keys()) if (!eventIds.has(id)) this.providerChecks.delete(id)
  }
}

export interface EventAutoCloseDependencies {
  /** Active, started events without open (matched/unmatched) bets. */
  listCandidates: () => Promise<EventAutoCloseCandidate[]>
  /** The gateway's provider socket feed is connected right now. Never throws (false when unknown). */
  feedHealthy: () => Promise<boolean>
  /** Provider league codes that currently have events for a sport; throws when the list cannot be read. */
  listSportLeagueCodes: (sportCode: string) => Promise<ReadonlySet<string>>
  /** Provider event codes currently listed under a league; throws when the list cannot be read. */
  listLeagueEventCodes: (leagueCode: string) => Promise<ReadonlySet<string>>
  /** Snapshot state per Match Odds market code (at most 200 codes); throws when the snapshot cannot be read. */
  matchOddsSnapshots: (marketCodes: string[]) => Promise<ReadonlyMap<string, MatchOddsSnapshot>>
  /** Raw provider Match Odds status: null when the provider has none, undefined when the lookup failed. Never throws. */
  providerMarketStatus: (eventCode: string, marketCode: string) => Promise<string | null | undefined>
  /** Pause between rationed provider lookups so bet validation can use the provider gate in between. */
  pause: () => Promise<void>
  /** Closes the event unless it gained an open bet meanwhile; true when it was closed. */
  close: (candidate: EventAutoCloseCandidate, reason: EventFinishReason, evidence: { snapshot: MatchOddsSnapshot; providerStatus: string | null | undefined }) => Promise<boolean>
  now: () => number
  stopped: () => boolean
  /** Optional report of each candidate's signals and decision (used by the dry-run check script). */
  onDecision?: (candidate: EventAutoCloseCandidate, decision: EventCloseDecision, signals: {
    listedByProvider: boolean | null
    snapshot: MatchOddsSnapshot
    providerStatus: string | null | undefined
    feedHealthy: boolean
  }) => void
}

export interface EventAutoCloseCycleStats {
  candidates: number
  finished: number
  providerChecks: number
  closed: number
  errors: string[]
}

const SNAPSHOT_BATCH = 200
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 200)

export async function runEventAutoCloseCycle(deps: EventAutoCloseDependencies, memory: EventAutoCloseMemory): Promise<EventAutoCloseCycleStats> {
  const stats: EventAutoCloseCycleStats = { candidates: 0, finished: 0, providerChecks: 0, closed: 0, errors: [] }
  const noteError = (message: string) => { if (stats.errors.length < 5) stats.errors.push(message) }
  const candidates = await deps.listCandidates()
  stats.candidates = candidates.length
  memory.retain(new Set(candidates.map((candidate) => candidate.eventId)))

  // A sport with no listed leagues at all means the provider list is empty or broken, not that every match ended.
  const sportLeagues = new Map<string, ReadonlySet<string> | null>()
  for (const sportCode of new Set(candidates.map((candidate) => candidate.sportCode))) {
    if (deps.stopped()) return stats
    try {
      const leagues = await deps.listSportLeagueCodes(sportCode)
      sportLeagues.set(sportCode, leagues.size ? leagues : null)
    } catch (error) {
      sportLeagues.set(sportCode, null)
      noteError(`sport ${sportCode}: ${errorText(error)}`)
    }
  }
  const leagueEvents = new Map<string, ReadonlySet<string> | null>()
  for (const candidate of candidates) {
    const leagues = sportLeagues.get(candidate.sportCode)
    if (!leagues || !leagues.has(candidate.leagueCode) || leagueEvents.has(candidate.leagueCode)) continue
    if (deps.stopped()) return stats
    try {
      leagueEvents.set(candidate.leagueCode, await deps.listLeagueEventCodes(candidate.leagueCode))
    } catch (error) {
      leagueEvents.set(candidate.leagueCode, null)
      noteError(`league ${candidate.leagueCode}: ${errorText(error)}`)
    }
  }
  const listed = (candidate: EventAutoCloseCandidate): boolean | null => {
    const leagues = sportLeagues.get(candidate.sportCode)
    if (!leagues) return null
    if (!leagues.has(candidate.leagueCode)) return false // the league has no listed events left
    const events = leagueEvents.get(candidate.leagueCode)
    return events ? events.has(candidate.eventCode) : null
  }

  const codeSnapshots = new Map<string, MatchOddsSnapshot>()
  const codes = [...new Set(candidates.flatMap((candidate) => candidate.matchOddsCodes))]
  for (let offset = 0; offset < codes.length; offset += SNAPSHOT_BATCH) {
    if (deps.stopped()) return stats
    const batch = codes.slice(offset, offset + SNAPSHOT_BATCH)
    try {
      const read = await deps.matchOddsSnapshots(batch)
      for (const code of batch) codeSnapshots.set(code, read.get(code) ?? 'unavailable')
    } catch (error) {
      for (const code of batch) codeSnapshots.set(code, 'unknown')
      noteError(`snapshots: ${errorText(error)}`)
    }
  }
  const snapshotOf = (candidate: EventAutoCloseCandidate) =>
    combineSnapshots(candidate.matchOddsCodes.map((code) => codeSnapshots.get(code) ?? 'unknown'))
  /** The market whose provider status can settle the question: a suspended one first. */
  const checkCodeOf = (candidate: EventAutoCloseCandidate) =>
    candidate.matchOddsCodes.find((code) => codeSnapshots.get(code) === 'suspended') ??
    candidate.matchOddsCodes.find((code) => codeSnapshots.get(code) === 'unavailable')

  // Not tradable and not visibly closed: only the provider's own status can tell a break from the end.
  const now = deps.now()
  const due = candidates
    .filter((candidate) => {
      const snapshot = snapshotOf(candidate)
      const needsStatus = snapshot === 'suspended' || (snapshot === 'unavailable' && listed(candidate) !== false)
      return needsStatus && checkCodeOf(candidate) && memory.providerCheckDue(candidate.eventId, now)
    })
    .sort((a, b) => memory.lastProviderCheck(a.eventId) - memory.lastProviderCheck(b.eventId))
    .slice(0, PROVIDER_STATUS_CHECKS_PER_CYCLE)
  for (const [index, candidate] of due.entries()) {
    if (deps.stopped()) return stats
    if (index > 0) await deps.pause()
    memory.recordProviderStatus(candidate.eventId, await deps.providerMarketStatus(candidate.eventCode, checkCodeOf(candidate)!), deps.now())
    stats.providerChecks++
  }

  const feedHealthy = await deps.feedHealthy()
  for (const candidate of candidates) {
    if (deps.stopped()) break
    const snapshot = snapshotOf(candidate)
    const providerStatus = memory.providerStatus(candidate.eventId)
    const listedByProvider = listed(candidate)
    const decision = eventCloseDecision({ snapshot, listedByProvider, providerStatus, feedHealthy })
    deps.onDecision?.(candidate, decision, { listedByProvider, snapshot, providerStatus, feedHealthy })
    if (decision.state === 'finished') stats.finished++
    if (!memory.observe(candidate.eventId, decision.state, deps.now()) || decision.state !== 'finished') continue
    try {
      if (await deps.close(candidate, decision.reason, { snapshot, providerStatus })) stats.closed++
      memory.forget(candidate.eventId)
    } catch (error) {
      noteError(`event ${candidate.eventId}: ${errorText(error)}`)
    }
  }
  return stats
}
