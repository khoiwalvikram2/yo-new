/**
 * Sports auto-result worker: every 60 seconds, asks the feed gateway for the results of markets that still hold open
 * bets and declares the ones it answers for, through the same service as the Manual Results screen
 * (sportsResultDeclareService.declareSportsResult), as a global (platform) result declared by 'auto-result'.
 *
 * Which markets (the candidate query, `loadCandidates`):
 *  - the market has open bets (sports_bets.status matched / unmatched);
 *  - its event has started (start_time <= now) and started within the last 7 days (start_time is stored as UTC
 *    wall-clock time in a `timestamp without time zone` column, so it is compared with now() at UTC);
 *  - it has no ACTIVE result (never declared twice). A market whose results were all rolled back is a candidate
 *    again, but an answer equal to one of its rolled-back results (same winner, same runs, VOID and VOID) is not
 *    declared: that would undo the admin's rollback a minute later. A corrected answer is declared;
 *  - the Auto Results Settings switch its type on (sportsAutoResultsPolicy.autoResultEnabledFor: the platform
 *    rows, tenant 'default'; the most specific of event / league / sport decides; match odds = Exchange;
 *    bookmaker and fancy only for cricket);
 *  - the gateway knows it: match odds and bookmaker by market_code, fancy by provider_market_code (fancy markets
 *    without one, i.e. from before migration 0029, are left to the admin; our own `f-…` fancy codes are never
 *    sent). Gateway ids are unique per event only, so every call pairs the event's event_code with its codes and
 *    answers are matched back within that event's call.
 *
 * Safety:
 *  - one process at a time: a session advisory lock (pg_try_advisory_lock) held on a dedicated connection for the
 *    tick; a tick that cannot take it does nothing. Ticks never overlap: the next one is scheduled when the last
 *    one ends, and an in-process flag refuses a second concurrent call.
 *  - bounded: at most 25 events per tick, one gateway call per event (at most 200 codes), 15 s timeout per call,
 *    no new call after 45 s of a tick; events rotate across ticks so ones that never resolve cannot starve the
 *    rest. When the gateway refuses an event's call as a whole (an in-progress event answers 503 for the whole
 *    request when one code is unknown), that event's codes are asked one per call, at most 40 such calls a tick;
 *    a code refused on its own is left out of the event's calls for 15 minutes (`askEvent`).
 *  - every declaration re-checks those rules under the market's advisory lock, inside its transaction, so a
 *    manual declare that lands meanwhile wins. The idempotency key is `auto:<marketId>:<n>` (n = the market's
 *    result rows so far + 1): the repo hands back, and settles against, any row that already carries the key, so
 *    an auto result that was rolled back must never be found again by the next one. One market failing never
 *    stops the others.
 *  - only an explicit gateway answer is used: a settle names this market's runner (or valid fancy runs), a void
 *    voids it; anything else (not terminal, unmapped, mismatched, a runner we do not have) is skipped.
 *
 * Kill switch: SPORTS_AUTO_RESULTS_WORKER=off (also the older SPORTS_AUTO_RESULTS_WORKER_ENABLED=false) keeps it
 * from starting; one line is logged at boot either way. Gateway base: SPORTS_API_BASE_URL.
 * SPORTS_AUTO_RESULTS_DEBUG=1 logs every skipped market with its reason.
 */
import type { PoolClient } from 'pg'
import { eq, inArray, sql } from 'drizzle-orm'
import { sportsAutoResultsTable, sportsResultsTable, sportsRunnersTable } from '@shared/db/schema.js'
import { db, pool } from '@src/db/client.js'
import { declareSportsResult } from './sportsResultDeclareService.js'
import {
  AUTO_RESULT_ACTOR, anyAutoResultToggleOn, autoDeclareBlockedBy, autoResultEnabledFor, decideAutoResult, gatewayCodeFor,
  newAutoResultPlanCursor, planAutoResultBatches, sportsAutoResultsWorkerEnabled,
  type AutoResultCandidate, type AutoResultsSettingRow, type GatewayMarketResult, type MarketResultHistoryRow, type RunnerRef,
} from './sportsAutoResultsPolicy.js'

export const SPORTS_AUTO_RESULTS_LOCK = 'sports_auto_results:worker'
export const SPORTS_AUTO_RESULTS_TICK_MS = 60_000
const FIRST_TICK_DELAY_MS = 20_000
const GATEWAY_TIMEOUT_MS = 15_000
const MAX_EVENTS_PER_TICK = 25
/** When an event's call is refused as a whole, its codes are asked one per call, at most this many calls a tick. */
const MAX_SINGLE_CODE_CALLS_PER_TICK = 40
/** A code the gateway refuses on its own is left out of the event's calls for this long. */
const PARK_CODE_MS = 15 * 60_000
/** No gateway call starts after this much of a tick; the events left are asked first next tick. */
const TICK_TIME_BUDGET_MS = 45_000
const LOOKBACK_DAYS = 7
const DEFAULT_GATEWAY_BASE = 'http://174.138.121.69' // the same default as src/adapters/sportsRegistry.ts

export type FetchMarketResults = (eventCode: string, codes: string[], signal: AbortSignal) => Promise<GatewayMarketResult[]>

export interface SportsAutoResultsLog {
  info(message: string): void
  warn(message: string): void
  debug(message: string): void
}

export interface SportsAutoResultsTickOptions {
  /** The gateway call; tests inject a stub. */
  fetchResults?: FetchMarketResults
  maxEvents?: number
  log?: SportsAutoResultsLog
}

export interface SportsAutoResultsTickStats {
  startedAt: string
  finishedAt: string | null
  /** Set when the tick did no work: another tick runs here, another process holds the lock, or no type is on. */
  skippedTick: 'busy' | 'locked' | 'no_settings' | null
  /** Markets with open bets, no result and a started event whose type the settings switch on. */
  candidates: number
  /** Of those, fancy markets without a provider market code: never asked. */
  withoutGatewayCode: number
  eventsPolled: number
  /** One-code calls made because an event's call was refused as a whole (HTTP 503 on an in-progress event). */
  singleCodeCalls: number
  /** Codes the gateway refused on their own this tick; left out of that event's calls for 15 minutes. */
  parkedCodes: number
  declared: number
  skipped: number
  errors: number
  errorMessages: string[]
}

const PREFIX = '[sports-auto-results]'
const consoleLog: SportsAutoResultsLog = {
  info: (message) => console.log(`${PREFIX} ${message}`),
  warn: (message) => console.warn(`${PREFIX} ${message}`),
  debug: (message) => { if (debugEnabled()) console.debug(`${PREFIX} ${message}`) },
}
function debugEnabled(): boolean {
  return /^(1|true|on|yes)$/i.test(String(process.env.SPORTS_AUTO_RESULTS_DEBUG ?? '').trim())
}

let timer: ReturnType<typeof setTimeout> | null = null
let started = false
let stopped = false
let running = false
let stopController = new AbortController()
let lastTick: SportsAutoResultsTickStats | null = null
const cursor = newAutoResultPlanCursor()
let providerCodeColumnSeen = false
/** `<event code>\n<code>` → until when the code is left out (it alone made the gateway refuse). */
const parkedCodes = new Map<string, number>()
/** Per event, where the next one-code-per-call pass starts. */
const singleCodeOffsets = new Map<string, number>()
const parkKey = (eventCode: string, code: string) => `${eventCode}\n${code}`

export { sportsAutoResultsWorkerEnabled }

export function getSportsAutoResultsWorkerStatus() {
  return { started, running, lastTick: lastTick ? { ...lastTick, errorMessages: [...lastTick.errorMessages] } : null }
}

function gatewayBaseUrl(): string {
  return String(process.env.SPORTS_API_BASE_URL || DEFAULT_GATEWAY_BASE).trim().replace(/\/+$/, '')
}

/** The gateway answered, but not 200: the request (not the network) was refused. */
export class GatewayHttpError extends Error {
  constructor(readonly status: number, detail = '') {
    super(`gateway answered HTTP ${status}${detail ? `: ${detail}` : ''}`)
  }
}

/** `GET {base}/get-market-results?event_id=&market_ids=`; the answer's `data` rows. */
export const fetchMarketResultsFromGateway: FetchMarketResults = async (eventCode, codes, signal) => {
  const url = new URL(gatewayBaseUrl() + '/get-market-results')
  url.searchParams.set('event_id', eventCode)
  url.searchParams.set('market_ids', codes.join(','))
  const response = await fetch(url, { signal, headers: { accept: 'application/json' } })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new GatewayHttpError(response.status, detail.replace(/\s+/g, ' ').slice(0, 160))
  }
  const body: any = await response.json()
  if (!body || !Array.isArray(body.data)) throw new Error('gateway answer has no data array')
  return body.data
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)

async function loadSettings(): Promise<AutoResultsSettingRow[]> {
  return db.select({
    sportId: sportsAutoResultsTable.sportId,
    leagueId: sportsAutoResultsTable.leagueId,
    eventId: sportsAutoResultsTable.eventId,
    exchangeEnabled: sportsAutoResultsTable.exchangeEnabled,
    bookmakerEnabled: sportsAutoResultsTable.bookmakerEnabled,
    fancyEnabled: sportsAutoResultsTable.fancyEnabled,
  }).from(sportsAutoResultsTable).where(eq(sportsAutoResultsTable.tenant, 'default'))
}

/** sports_markets.provider_market_code arrives with migration 0029; until a database has it, fancy is not asked. */
async function hasProviderCodeColumn(): Promise<boolean> {
  if (providerCodeColumnSeen) return true
  const result: any = await db.execute(sql`
    select 1 from information_schema.columns
    where table_schema = current_schema() and table_name = 'sports_markets' and column_name = 'provider_market_code'
    limit 1`)
  providerCodeColumnSeen = (result?.rows ?? []).length > 0
  return providerCodeColumnSeen
}

async function loadCandidates(): Promise<AutoResultCandidate[]> {
  const providerCode = (await hasProviderCodeColumn()) ? sql.raw('m.provider_market_code') : sql.raw('null::text')
  const result: any = await db.execute(sql`
    with open_markets as (
      select distinct b.market_id from sports_bets b where b.status in ('matched', 'unmatched')
    )
    select m.id as market_id, m.market_code, ${providerCode} as provider_market_code, m.type as market_type,
           m.name as market_name, e.id as event_id, e.event_code, l.id as league_id, s.id as sport_id, s.sport_code
    from open_markets om
    join sports_markets m on m.id = om.market_id
    join sports_events e on e.id = m.event_id
    join sports_leagues l on l.id = e.league_id
    join sports s on s.id = l.sport_id
    where e.start_time is not null
      and e.start_time <= timezone('UTC', now())
      and e.start_time > timezone('UTC', now()) - make_interval(days => ${LOOKBACK_DAYS})
      and not exists (select 1 from sports_results r where r.market_id = m.id and r.rolled_back_at is null)
    order by e.event_code, m.id`)
  return (result?.rows ?? []).map((row: any) => ({
    marketId: String(row.market_id),
    marketCode: String(row.market_code ?? ''),
    providerMarketCode: row.provider_market_code == null ? null : String(row.provider_market_code),
    marketType: String(row.market_type ?? ''),
    marketName: String(row.market_name ?? ''),
    eventId: String(row.event_id),
    eventCode: String(row.event_code ?? ''),
    leagueId: String(row.league_id),
    sportId: String(row.sport_id),
    sportCode: String(row.sport_code ?? ''),
  }))
}

async function loadRunners(marketIds: string[]): Promise<Map<string, RunnerRef[]>> {
  const byMarket = new Map<string, RunnerRef[]>()
  if (!marketIds.length) return byMarket
  const rows = await db.select({ id: sportsRunnersTable.id, marketId: sportsRunnersTable.marketId, selectionCode: sportsRunnersTable.selectionCode })
    .from(sportsRunnersTable).where(inArray(sportsRunnersTable.marketId, marketIds))
  for (const row of rows) {
    const list = byMarket.get(row.marketId) ?? []
    list.push({ id: row.id, selectionCode: row.selectionCode })
    byMarket.set(row.marketId, list)
  }
  return byMarket
}

/** Every result row (active and rolled back) of the markets, by market. */
async function loadResultHistory(marketIds: string[]): Promise<Map<string, MarketResultHistoryRow[]>> {
  const byMarket = new Map<string, MarketResultHistoryRow[]>()
  if (!marketIds.length) return byMarket
  const rows = await db.select({
    marketId: sportsResultsTable.marketId,
    runnerId: sportsResultsTable.runnerId,
    selectionName: sportsResultsTable.selectionName,
    result: sportsResultsTable.result,
    rolledBackAt: sportsResultsTable.rolledBackAt,
    idempotencyKey: sportsResultsTable.idempotencyKey,
  }).from(sportsResultsTable).where(inArray(sportsResultsTable.marketId, marketIds))
  for (const row of rows) {
    const list = byMarket.get(row.marketId) ?? []
    list.push(row)
    byMarket.set(row.marketId, list)
  }
  return byMarket
}

/** Runs `fn` while holding the worker's session advisory lock on its own connection; 'locked' when another holds it. */
async function withWorkerLock<T>(fn: () => Promise<T>): Promise<T | 'locked'> {
  const client: PoolClient = await pool.connect()
  let locked = false
  let broken = false
  const onError = () => { broken = true }
  client.on('error', onError)
  try {
    const result = await client.query('select pg_try_advisory_lock(hashtext($1::text)) as locked', [SPORTS_AUTO_RESULTS_LOCK])
    locked = result.rows[0]?.locked === true
    if (!locked) return 'locked'
    return await fn()
  } finally {
    if (locked && !broken) {
      try { await client.query('select pg_advisory_unlock(hashtext($1::text))', [SPORTS_AUTO_RESULTS_LOCK]) } catch { broken = true }
    }
    client.removeListener('error', onError)
    // A broken connection is destroyed, which also drops any lock it held.
    client.release(broken)
  }
}

/**
 * The gateway's answers for one event: one call with every code not parked. When the gateway refuses that call
 * (not 200: on an in-progress event one code it does not know fails the whole request with 503), the codes are
 * asked one per call, within the tick's budget and starting where the last such pass stopped. Codes refused on
 * their own while another code of the event was answered are parked for 15 minutes, so the event's next call goes
 * through; when no code is answered (the gateway refuses everything) nothing is parked and the event counts as an
 * error. A network failure or timeout is an error for the event, never retried code by code (that would only
 * multiply the wait). null: nothing usable.
 */
async function askEvent(
  eventCode: string,
  allCodes: string[],
  fetchResults: FetchMarketResults,
  budget: { singleCalls: number },
  stats: SportsAutoResultsTickStats,
  log: SportsAutoResultsLog,
): Promise<GatewayMarketResult[] | null> {
  const codes = allCodes.filter((code) => !parkedCodes.has(parkKey(eventCode, code)))
  if (!codes.length) return []
  const call = async (list: string[]) => {
    const signal = AbortSignal.any([stopController.signal, AbortSignal.timeout(GATEWAY_TIMEOUT_MS)])
    const answers = await fetchResults(eventCode, list, signal)
    if (!Array.isArray(answers)) throw new Error('gateway answer is not a list')
    return answers
  }
  const fail = (error: unknown) => {
    stats.errors++
    stats.errorMessages.push(`event ${eventCode}: ${errorText(error)}`)
    log.warn(`gateway call for event ${eventCode} failed: ${errorText(error)}`)
  }
  try {
    return await call(codes)
  } catch (error) {
    if (!(error instanceof GatewayHttpError) || codes.length === 1) {
      fail(error)
      return null
    }
    log.warn(`event ${eventCode}: ${errorText(error)} for ${codes.length} codes; asking one code per call`)
  }

  const offset = (singleCodeOffsets.get(eventCode) ?? 0) % codes.length
  const rotated = [...codes.slice(offset), ...codes.slice(0, offset)]
  const answers: GatewayMarketResult[] = []
  const refused: string[] = []
  let answered = 0
  let asked = 0
  let lastRefusal: unknown = null
  for (const code of rotated) {
    if (stopped || budget.singleCalls <= 0) break
    // Three refusals and no answer: the gateway refuses this event as a whole; stop spending the budget.
    if (!answered && refused.length >= 3) break
    budget.singleCalls--
    stats.singleCodeCalls++
    asked++
    try {
      answers.push(...await call([code]))
      answered++
    } catch (error) {
      if (!(error instanceof GatewayHttpError)) {
        fail(error)
        break
      }
      refused.push(code)
      lastRefusal = error
    }
  }
  singleCodeOffsets.set(eventCode, (offset + asked) % codes.length)
  if (answered) {
    for (const code of refused) {
      parkedCodes.set(parkKey(eventCode, code), Date.now() + PARK_CODE_MS)
      stats.parkedCodes++
      log.warn(`event ${eventCode}: code ${code} refused on its own; left out of its calls for 15 minutes`)
    }
  } else if (refused.length) {
    fail(lastRefusal)
    return null
  }
  return answers
}

async function runLocked(stats: SportsAutoResultsTickStats, options: SportsAutoResultsTickOptions, log: SportsAutoResultsLog) {
  const settings = await loadSettings()
  if (!anyAutoResultToggleOn(settings)) {
    stats.skippedTick = 'no_settings'
    return
  }
  const enabled = (await loadCandidates()).filter((candidate) => autoResultEnabledFor(settings, candidate))
  stats.candidates = enabled.length
  const askable = enabled.filter((candidate) => {
    if (gatewayCodeFor(candidate)) return true
    stats.withoutGatewayCode++
    log.debug(`skip market ${candidate.marketId} (${candidate.marketName}): no_gateway_code`)
    return false
  })
  const previousLastEvent = cursor.lastEventCode
  const batches = planAutoResultBatches(askable, cursor, options.maxEvents ?? MAX_EVENTS_PER_TICK)
  const fetchResults = options.fetchResults ?? fetchMarketResultsFromGateway
  const tickStarted = Date.now()
  const budget = { singleCalls: MAX_SINGLE_CODE_CALLS_PER_TICK }
  for (const [key, until] of parkedCodes) if (until <= tickStarted) parkedCodes.delete(key)
  let lastAskedEvent: string | null = null

  for (const batch of batches) {
    if (stopped) break
    if (Date.now() - tickStarted > TICK_TIME_BUDGET_MS) {
      // Out of time: the events not asked come first next tick.
      cursor.lastEventCode = lastAskedEvent ?? previousLastEvent
      log.debug(`tick time budget spent; ${batches.length - stats.eventsPolled} event(s) left for the next tick`)
      break
    }
    stats.eventsPolled++
    lastAskedEvent = batch.eventCode
    const answers = await askEvent(batch.eventCode, batch.codes, fetchResults, budget, stats, log)
    if (!answers) continue

    // Gateway ids are unique per event only: these answers belong to this event's call(s).
    const byCode = new Map<string, GatewayMarketResult>()
    const duplicateAnswers = new Set<string>()
    for (const answer of answers) {
      if (!answer || typeof answer !== 'object' || answer.marketId == null) continue
      const code = String(answer.marketId)
      if (byCode.has(code)) duplicateAnswers.add(code)
      byCode.set(code, answer)
    }
    const codeUse = new Map<string, number>()
    for (const candidate of batch.candidates) {
      const code = gatewayCodeFor(candidate)!
      codeUse.set(code, (codeUse.get(code) ?? 0) + 1)
    }

    let runners: Map<string, RunnerRef[]>
    let history: Map<string, MarketResultHistoryRow[]>
    try {
      runners = await loadRunners(batch.candidates.filter((c) => c.marketType !== 'fancy').map((c) => c.marketId))
      history = await loadResultHistory(batch.candidates.map((c) => c.marketId))
    } catch (error) {
      stats.errors++
      stats.errorMessages.push(`event ${batch.eventCode}: ${errorText(error)}`)
      log.warn(`runners / results for event ${batch.eventCode} could not be read: ${errorText(error)}`)
      continue
    }

    for (const candidate of batch.candidates) {
      if (stopped) break
      const code = gatewayCodeFor(candidate)!
      const decision = parkedCodes.has(parkKey(candidate.eventCode, code))
        ? { kind: 'skip' as const, reason: 'gateway_code_parked' }
        : (codeUse.get(code) ?? 0) > 1
        ? { kind: 'skip' as const, reason: 'duplicate_gateway_code' }
        : duplicateAnswers.has(code)
          ? { kind: 'skip' as const, reason: 'duplicate_answer' }
          : decideAutoResult(candidate, byCode.get(code), runners.get(candidate.marketId) ?? [], history.get(candidate.marketId) ?? [])
      if (decision.kind === 'skip') {
        stats.skipped++
        log.debug(`skip market ${candidate.marketId} (${candidate.marketName}, event ${candidate.eventCode}): ${decision.reason}`)
        continue
      }
      const input = decision.input
      try {
        const outcome = await declareSportsResult(input, {
          tenant: 'default',
          whitelabelId: 'default',
          actorId: AUTO_RESULT_ACTOR,
          userAgent: 'sports-auto-results-worker',
          isGlobal: true,
        }, {
          // The same rules again, under the market lock, against the rows as they are now.
          precheck: (existing) => existing.some((row) => row.idempotencyKey === input.idempotencyKey)
            ? 'idempotency_key_used'
            : autoDeclareBlockedBy(input, existing.filter((row) => row.marketId === input.marketId)),
        })
        if (outcome.success) {
          stats.declared++
          const what = input.selectionName === 'VOID' ? 'VOID'
            : input.marketType === 'fancy' ? `runs ${input.result}` : `winner runner ${input.runnerId}`
          log.info(`declared ${input.marketType} market ${candidate.marketId} (${candidate.marketName}, event ${candidate.eventCode}): ${what}; ${outcome.betsSettled ?? 0} bet(s) settled`)
        } else if (outcome.skippedReason) {
          stats.skipped++
          log.debug(`skip market ${candidate.marketId}: ${outcome.skippedReason} (at declare time)`)
        } else {
          stats.errors++
          stats.errorMessages.push(`market ${candidate.marketId}: ${outcome.message}`)
          log.warn(`declaring market ${candidate.marketId} (${candidate.marketName}) failed: ${outcome.message}`)
        }
      } catch (error) {
        stats.errors++
        stats.errorMessages.push(`market ${candidate.marketId}: ${errorText(error)}`)
        log.warn(`declaring market ${candidate.marketId} (${candidate.marketName}) failed: ${errorText(error)}`)
      }
    }
  }
}

/** One pass. Exported for tests and for a manual run; the timer calls it every 60 s. */
export async function runSportsAutoResultsTick(options: SportsAutoResultsTickOptions = {}): Promise<SportsAutoResultsTickStats> {
  const log = options.log ?? consoleLog
  const stats: SportsAutoResultsTickStats = {
    startedAt: new Date().toISOString(), finishedAt: null, skippedTick: null,
    candidates: 0, withoutGatewayCode: 0, eventsPolled: 0, singleCodeCalls: 0, parkedCodes: 0, declared: 0, skipped: 0, errors: 0, errorMessages: [],
  }
  if (running) {
    stats.skippedTick = 'busy'
    stats.finishedAt = new Date().toISOString()
    return stats
  }
  running = true
  try {
    const outcome = await withWorkerLock(() => runLocked(stats, options, log))
    if (outcome === 'locked') stats.skippedTick = 'locked'
  } catch (error) {
    stats.errors++
    stats.errorMessages.push(errorText(error))
    log.warn(`tick failed: ${errorText(error)}`)
  } finally {
    running = false
    stats.finishedAt = new Date().toISOString()
    stats.errorMessages = stats.errorMessages.slice(0, 20)
    lastTick = stats
  }
  if (stats.declared || stats.errors) {
    log.info(`tick: ${stats.declared} declared, ${stats.skipped} skipped, ${stats.errors} error(s), ${stats.eventsPolled} event(s) asked, ${stats.candidates} candidate market(s)`)
  }
  return stats
}

function schedule(delay: number) {
  if (stopped) return
  timer = setTimeout(async () => {
    timer = null
    try { await runSportsAutoResultsTick() } catch { /* the tick logs its own failures */ }
    schedule(SPORTS_AUTO_RESULTS_TICK_MS)
  }, delay)
  timer.unref?.()
}

/** Starts the 60 s loop unless the kill switch is set. Logs one line either way. */
export async function startSportsAutoResultsWorker(): Promise<void> {
  if (started) return
  if (!sportsAutoResultsWorkerEnabled()) {
    console.log(`${PREFIX} worker off (SPORTS_AUTO_RESULTS_WORKER=off)`)
    return
  }
  started = true
  stopped = false
  stopController = new AbortController()
  console.log(`${PREFIX} worker on: every ${SPORTS_AUTO_RESULTS_TICK_MS / 1000}s, gateway ${gatewayBaseUrl()}; set SPORTS_AUTO_RESULTS_WORKER=off to disable`)
  schedule(FIRST_TICK_DELAY_MS)
}

export function stopSportsAutoResultsWorker(): void {
  stopped = true
  started = false
  if (timer) clearTimeout(timer)
  timer = null
  stopController.abort()
}
