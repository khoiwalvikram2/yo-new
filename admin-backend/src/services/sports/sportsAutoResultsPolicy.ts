/**
 * The auto-result worker's decisions, kept free of the database and the network so they are unit-tested on their
 * own (sportsAutoResultsWorker.ts does the I/O).
 *
 *  - `autoResultEnabledFor`: does the Auto Results Settings screen switch this market's type on?
 *  - `gatewayCodeFor`: the market id the feed gateway knows the market by.
 *  - `decideAutoResult`: turn one gateway answer into a declaration, or a reason to leave the market alone.
 *  - `planAutoResultBatches`: which events are asked this tick, and with which codes.
 */
import type { SportsResultCreateInput } from '@src/repos/sports/sportsResultsRepo.js'

export type AutoMarketKind = 'exchange' | 'bookmaker' | 'fancy'

/** Who declared an automatic result (sports_results.declared_by). */
export const AUTO_RESULT_ACTOR = 'auto-result'
export const CRICKET_SPORT_CODE = '4'
/** The gateway refuses more than 200 market ids in one call. */
export const MAX_CODES_PER_CALL = 200

/** One Auto Results Settings row (sports_auto_results). Only the scope and the three toggles are read. */
export interface AutoResultsSettingRow {
  sportId: string | null
  leagueId: string | null
  eventId: string | null
  exchangeEnabled: boolean
  bookmakerEnabled: boolean
  fancyEnabled: boolean
}

/** A market with open bets, no result row, and a started event (the worker's candidate query). */
export interface AutoResultCandidate {
  marketId: string
  marketCode: string
  providerMarketCode: string | null
  /** sports_markets.type */
  marketType: string
  marketName: string
  eventId: string
  eventCode: string
  leagueId: string
  sportId: string
  sportCode: string
}

/** One row of the gateway's `GET /get-market-results` answer. */
export interface GatewayMarketResult {
  eventId?: string | null
  marketId?: string | null
  marketType?: string | null
  resultAvailable?: boolean | null
  action?: string | null
  result?: unknown
  winningSelectionId?: unknown
  status?: string | null
  reason?: string | null
}

export interface RunnerRef {
  id: string
  selectionCode: string
}

/** A sports_results row of the market (active or rolled back), as far as the worker compares it. */
export interface MarketResultHistoryRow {
  runnerId: string | null
  selectionName: string | null
  result: string | null
  rolledBackAt: Date | string | null
  idempotencyKey?: string | null
}

/** Statuses that void every bet of the market (sportsSettlementService.determineBetOutcome). */
const VOID_STATUSES = new Set(['VOID', 'CANCELLED', 'SUSPENDED'])
const isVoidOutcome = (selectionName: string | null | undefined) => VOID_STATUSES.has(String(selectionName ?? ''))

/** True when the declaration would settle the market the way an earlier, rolled-back result did. */
export function sameOutcome(input: SportsResultCreateInput, row: MarketResultHistoryRow): boolean {
  const inputVoid = isVoidOutcome(input.selectionName)
  const rowVoid = isVoidOutcome(row.selectionName)
  if (inputVoid || rowVoid) return inputVoid && rowVoid
  if (input.marketType === 'fancy') {
    if (input.result == null || row.result == null || String(row.result).trim() === '') return false
    const a = Number(input.result), b = Number(row.result)
    return Number.isFinite(a) && Number.isFinite(b) && a === b
  }
  return !!input.runnerId && !!row.runnerId && String(row.runnerId) === String(input.runnerId)
}

/** `auto:<marketId>:<n>`, n = the market's result rows so far + 1: never the key of an earlier (rolled-back) row. */
export function autoIdempotencyKey(marketId: string, history: readonly MarketResultHistoryRow[]): string {
  return `auto:${marketId}:${history.length + 1}`
}

/**
 * Why the worker must not declare `input` given the market's result rows, or null. Never twice: an active result
 * stops it. A market whose results were all rolled back is declared again, but not with an outcome the admin
 * already rolled back (that would undo the rollback a minute later); a corrected answer goes through.
 */
export function autoDeclareBlockedBy(input: SportsResultCreateInput, history: readonly MarketResultHistoryRow[]): string | null {
  if (history.some((row) => !row.rolledBackAt)) return 'active_result_exists'
  if (history.some((row) => sameOutcome(input, row))) return 'same_as_rolled_back'
  if (input.idempotencyKey && history.some((row) => row.idempotencyKey === input.idempotencyKey)) return 'idempotency_key_used'
  return null
}

/** sports_markets.type → the result's market type. Anything but these three stays manual. */
export function marketKindOf(type: string | null | undefined): AutoMarketKind | null {
  const value = String(type ?? '').trim().toLowerCase()
  if (value === 'match_odds') return 'exchange'
  if (value === 'bookmaker') return 'bookmaker'
  if (value === 'fancy') return 'fancy'
  return null
}

const scopeRank = (row: AutoResultsSettingRow) => (row.eventId ? 3 : row.leagueId ? 2 : row.sportId ? 1 : 0)

/**
 * The most specific settings row that covers the market decides: an event row over a league row over a sport row
 * (a row covers the market when every scope field it sets is the market's). The UI only ever sets the three
 * market-type toggles, so `enabled` / `auto_declare_enabled` are not read. Two rows of the same scope that
 * disagree count as off. Bookmaker and fancy are cricket only, as on the manual declare.
 */
export function autoResultEnabledFor(
  settings: readonly AutoResultsSettingRow[],
  candidate: Pick<AutoResultCandidate, 'marketType' | 'eventId' | 'leagueId' | 'sportId' | 'sportCode'>
): boolean {
  const kind = marketKindOf(candidate.marketType)
  if (!kind) return false
  if (kind !== 'exchange' && String(candidate.sportCode) !== CRICKET_SPORT_CODE) return false
  const covering = settings.filter((row) =>
    scopeRank(row) > 0 &&
    (!row.sportId || row.sportId === candidate.sportId) &&
    (!row.leagueId || row.leagueId === candidate.leagueId) &&
    (!row.eventId || row.eventId === candidate.eventId)
  )
  if (!covering.length) return false
  const top = Math.max(...covering.map(scopeRank))
  const deciding = covering.filter((row) => scopeRank(row) === top)
  const toggle = kind === 'exchange' ? 'exchangeEnabled' : kind === 'bookmaker' ? 'bookmakerEnabled' : 'fancyEnabled'
  return deciding.every((row) => row[toggle] === true)
}

/** True when some settings row switches any market type on (no row on: the tick stops before its queries). */
export function anyAutoResultToggleOn(settings: readonly AutoResultsSettingRow[]): boolean {
  return settings.some((row) => scopeRank(row) > 0 && (row.exchangeEnabled || row.bookmakerEnabled || row.fancyEnabled))
}

/**
 * The id the gateway knows the market by: the market code for match odds and bookmaker; for fancy, the provider's
 * fancy id stored at bet time (sports_markets.provider_market_code). Our own fancy market codes are made up, so a
 * fancy market without a provider code is never asked (null).
 */
export function gatewayCodeFor(candidate: Pick<AutoResultCandidate, 'marketType' | 'marketCode' | 'providerMarketCode'>): string | null {
  const kind = marketKindOf(candidate.marketType)
  if (!kind) return null
  const code = kind === 'fancy' ? candidate.providerMarketCode : candidate.marketCode
  const trimmed = String(code ?? '').trim()
  return trimmed ? trimmed : null
}

/** Runs as the gateway sends them: a whole number, or up to two decimals; never negative. */
const FANCY_RUNS = /^\d{1,9}(\.\d{1,2})?$/

export type AutoResultDecision =
  | { kind: 'declare'; input: SportsResultCreateInput }
  | { kind: 'skip'; reason: string }

const skip = (reason: string): AutoResultDecision => ({ kind: 'skip', reason })

/**
 * One gateway answer → a declaration encoded exactly as the Manual Results screen encodes it
 * (admin manualResultsModel.buildCreateSportsResultInput):
 *  - match odds / bookmaker winner: `runnerId` = the runner of THIS market whose selection code is the gateway's
 *    winning selection id;
 *  - fancy runs: `selectionName` = the market name, `result` = the runs;
 *  - void (any type): `selectionName` = 'VOID', no runner, no result.
 * Anything else, including an answer that does not name this market or disagrees on its type, is a skip; so is
 * a declaration `autoDeclareBlockedBy` refuses given the market's result rows (`history`).
 */
export function decideAutoResult(
  candidate: AutoResultCandidate,
  answer: GatewayMarketResult | null | undefined,
  runners: readonly RunnerRef[],
  history: readonly MarketResultHistoryRow[] = []
): AutoResultDecision {
  const decision = mapAnswer(candidate, answer, runners, autoIdempotencyKey(candidate.marketId, history))
  if (decision.kind === 'skip') return decision
  const blocked = autoDeclareBlockedBy(decision.input, history)
  return blocked ? skip(blocked) : decision
}

function mapAnswer(
  candidate: AutoResultCandidate,
  answer: GatewayMarketResult | null | undefined,
  runners: readonly RunnerRef[],
  idempotencyKey: string
): AutoResultDecision {
  const kind = marketKindOf(candidate.marketType)
  if (!kind) return skip('unsupported_market_type')
  const code = gatewayCodeFor(candidate)
  if (!code) return skip('no_gateway_code')
  if (!answer || typeof answer !== 'object') return skip('no_answer')
  if (answer.marketId != null && String(answer.marketId) !== code) return skip('answer_market_mismatch')
  if (answer.eventId != null && String(answer.eventId) !== String(candidate.eventCode)) return skip('answer_event_mismatch')
  if (answer.resultAvailable !== true) return skip(String(answer.reason || 'result_not_available'))
  if (answer.marketType != null && String(answer.marketType) !== kind) return skip('market_type_mismatch')

  const base: SportsResultCreateInput = {
    sportId: candidate.sportId,
    leagueId: candidate.leagueId,
    eventId: candidate.eventId,
    marketId: candidate.marketId,
    marketType: kind,
    idempotencyKey,
  }

  if (answer.action === 'void') return { kind: 'declare', input: { ...base, selectionName: 'VOID' } }
  if (answer.action !== 'settle') return skip('unsupported_action')

  if (kind === 'fancy') {
    if (typeof answer.result !== 'string' || !FANCY_RUNS.test(answer.result)) return skip('invalid_fancy_result')
    const name = String(candidate.marketName ?? '').trim()
    if (!name) return skip('fancy_market_name_missing')
    return { kind: 'declare', input: { ...base, selectionName: candidate.marketName, result: answer.result } }
  }

  const winning = typeof answer.winningSelectionId === 'string' || typeof answer.winningSelectionId === 'number'
    ? String(answer.winningSelectionId).trim()
    : ''
  if (!winning) return skip('winning_selection_missing')
  const matches = runners.filter((runner) => String(runner.selectionCode) === winning)
  if (matches.length !== 1) return skip(matches.length ? 'winning_runner_ambiguous' : 'winning_runner_not_found')
  return { kind: 'declare', input: { ...base, runnerId: matches[0].id } }
}

export interface AutoResultEventBatch {
  eventCode: string
  /** The candidates asked in this call, at most MAX_CODES_PER_CALL distinct codes. */
  candidates: AutoResultCandidate[]
  codes: string[]
}

export interface AutoResultPlanCursor {
  /** The last event code asked; the next tick starts after it, so events that never resolve cannot starve others. */
  lastEventCode: string
  /** Per event, where the next call's codes start, for an event with more than MAX_CODES_PER_CALL codes. */
  codeOffsets: Map<string, number>
}

export function newAutoResultPlanCursor(): AutoResultPlanCursor {
  return { lastEventCode: '', codeOffsets: new Map() }
}

/**
 * Group the candidates (each with a gateway code) by event and pick at most `maxEvents` events, one call each,
 * rotating through the events (and through an event's codes) across ticks. Updates the cursor in place.
 */
export function planAutoResultBatches(
  candidates: readonly AutoResultCandidate[],
  cursor: AutoResultPlanCursor,
  maxEvents: number
): AutoResultEventBatch[] {
  const byEvent = new Map<string, Map<string, AutoResultCandidate[]>>()
  for (const candidate of candidates) {
    const code = gatewayCodeFor(candidate)
    if (!code || !candidate.eventCode) continue
    const codes = byEvent.get(candidate.eventCode) ?? new Map<string, AutoResultCandidate[]>()
    const list = codes.get(code) ?? []
    list.push(candidate)
    codes.set(code, list)
    byEvent.set(candidate.eventCode, codes)
  }
  for (const eventCode of [...cursor.codeOffsets.keys()]) if (!byEvent.has(eventCode)) cursor.codeOffsets.delete(eventCode)

  const eventCodes = [...byEvent.keys()].sort()
  const after = eventCodes.filter((code) => code > cursor.lastEventCode)
  const before = eventCodes.filter((code) => code <= cursor.lastEventCode)
  const picked = [...after, ...before].slice(0, Math.max(0, maxEvents))

  const batches: AutoResultEventBatch[] = []
  for (const eventCode of picked) {
    const codesMap = byEvent.get(eventCode)!
    const allCodes = [...codesMap.keys()].sort()
    const offset = (cursor.codeOffsets.get(eventCode) ?? 0) % allCodes.length
    const codes = [...allCodes.slice(offset), ...allCodes.slice(0, offset)].slice(0, MAX_CODES_PER_CALL)
    if (allCodes.length > MAX_CODES_PER_CALL) cursor.codeOffsets.set(eventCode, (offset + codes.length) % allCodes.length)
    else cursor.codeOffsets.delete(eventCode)
    batches.push({ eventCode, codes, candidates: codes.flatMap((code) => codesMap.get(code)!) })
    cursor.lastEventCode = eventCode
  }
  return batches
}

/**
 * The kill switch: on unless SPORTS_AUTO_RESULTS_WORKER is off / false / 0 / no / disabled. The older
 * SPORTS_AUTO_RESULTS_WORKER_ENABLED=false (already in some .env files) also keeps it off, unless
 * SPORTS_AUTO_RESULTS_WORKER says on explicitly.
 */
export function sportsAutoResultsWorkerEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const off = /^(off|false|0|no|disabled)$/
  const flag = String(env.SPORTS_AUTO_RESULTS_WORKER ?? '').trim().toLowerCase()
  if (off.test(flag)) return false
  if (/^(on|true|1|yes|enabled)$/.test(flag)) return true
  return !off.test(String(env.SPORTS_AUTO_RESULTS_WORKER_ENABLED ?? '').trim().toLowerCase())
}
