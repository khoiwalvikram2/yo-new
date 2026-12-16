/**
 * The auto-result worker's pure decisions (sportsAutoResultsPolicy.ts): settings precedence, the gateway code,
 * the answer → declaration mapping, the rolled-back rule, event batching and the kill switch. No database.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  autoDeclareBlockedBy, autoIdempotencyKey, autoResultEnabledFor, anyAutoResultToggleOn, decideAutoResult, gatewayCodeFor,
  marketKindOf, MAX_CODES_PER_CALL, newAutoResultPlanCursor, planAutoResultBatches, sameOutcome, sportsAutoResultsWorkerEnabled,
  type AutoResultCandidate, type AutoResultsSettingRow, type MarketResultHistoryRow,
} from '../sportsAutoResultsPolicy.js'

const candidate = (over: Partial<AutoResultCandidate> = {}): AutoResultCandidate => ({
  marketId: 'm1', marketCode: '1.234', providerMarketCode: null, marketType: 'match_odds', marketName: 'Match Odds',
  eventId: 'e1', eventCode: '35000001', leagueId: 'l1', sportId: 's1', sportCode: '4', ...over,
})
const row = (over: Partial<AutoResultsSettingRow> = {}): AutoResultsSettingRow => ({
  sportId: null, leagueId: null, eventId: null, exchangeEnabled: false, bookmakerEnabled: false, fancyEnabled: false, ...over,
})
const runners = [{ id: 'r-a', selectionCode: '5728188' }, { id: 'r-b', selectionCode: '5728189' }]
const rolledBack = (over: Partial<MarketResultHistoryRow> = {}): MarketResultHistoryRow => ({
  runnerId: null, selectionName: null, result: null, rolledBackAt: new Date('2026-12-01T00:00:00Z'), idempotencyKey: null, ...over,
})

test('market types: match odds is exchange; bookmaker and fancy as stored; anything else stays manual', () => {
  assert.equal(marketKindOf('match_odds'), 'exchange')
  assert.equal(marketKindOf(' MATCH_ODDS '), 'exchange')
  assert.equal(marketKindOf('bookmaker'), 'bookmaker')
  assert.equal(marketKindOf('fancy'), 'fancy')
  assert.equal(marketKindOf('over_under'), null)
  assert.equal(marketKindOf(null), null)
})

test('settings: no covering row, or a covering row with the toggle off, is off', () => {
  assert.equal(autoResultEnabledFor([], candidate()), false)
  assert.equal(autoResultEnabledFor([row({ sportId: 's1', bookmakerEnabled: true, fancyEnabled: true })], candidate()), false)
  assert.equal(autoResultEnabledFor([row({ sportId: 'other', exchangeEnabled: true })], candidate()), false)
  assert.equal(autoResultEnabledFor([row({ exchangeEnabled: true })], candidate()), false, 'a row with no scope covers nothing')
  assert.equal(autoResultEnabledFor([row({ sportId: 's1', exchangeEnabled: true })], candidate()), true)
})

test('settings: event over league over sport, both ways', () => {
  const sportOn = row({ sportId: 's1', exchangeEnabled: true })
  const leagueOff = row({ sportId: 's1', leagueId: 'l1', exchangeEnabled: false, fancyEnabled: true })
  const eventOn = row({ sportId: 's1', leagueId: 'l1', eventId: 'e1', exchangeEnabled: true })
  assert.equal(autoResultEnabledFor([sportOn, leagueOff], candidate()), false, 'the league row turns the sport row off')
  assert.equal(autoResultEnabledFor([sportOn, leagueOff, eventOn], candidate()), true, 'the event row turns it back on')
  assert.equal(autoResultEnabledFor([sportOn, leagueOff, eventOn], candidate({ eventId: 'e2' })), false, 'another event of the league')
  assert.equal(autoResultEnabledFor([sportOn, leagueOff], candidate({ leagueId: 'l2' })), true, 'another league of the sport')
  const eventOff = row({ eventId: 'e1', exchangeEnabled: false, bookmakerEnabled: true })
  assert.equal(autoResultEnabledFor([sportOn, eventOff], candidate()), false, 'an event row without the sport set still wins')
})

test('settings: each type reads its own toggle; two rows of one scope that disagree count as off', () => {
  const rows = [row({ sportId: 's1', exchangeEnabled: false, bookmakerEnabled: true, fancyEnabled: false })]
  assert.equal(autoResultEnabledFor(rows, candidate({ marketType: 'bookmaker' })), true)
  assert.equal(autoResultEnabledFor(rows, candidate({ marketType: 'fancy' })), false)
  assert.equal(autoResultEnabledFor(rows, candidate()), false)
  const split = [row({ sportId: 's1', exchangeEnabled: true }), row({ sportId: 's1', exchangeEnabled: false })]
  assert.equal(autoResultEnabledFor(split, candidate()), false)
  const agree = [row({ sportId: 's1', exchangeEnabled: true }), row({ sportId: 's1', exchangeEnabled: true })]
  assert.equal(autoResultEnabledFor(agree, candidate()), true)
})

test('settings: bookmaker and fancy are cricket only; an unknown market type is never on', () => {
  const rows = [row({ sportId: 's1', exchangeEnabled: true, bookmakerEnabled: true, fancyEnabled: true })]
  assert.equal(autoResultEnabledFor(rows, candidate({ sportCode: '1', marketType: 'bookmaker' })), false)
  assert.equal(autoResultEnabledFor(rows, candidate({ sportCode: '1', marketType: 'fancy' })), false)
  assert.equal(autoResultEnabledFor(rows, candidate({ sportCode: '1' })), true)
  assert.equal(autoResultEnabledFor(rows, candidate({ marketType: 'over_under' })), false)
  assert.equal(anyAutoResultToggleOn(rows), true)
  assert.equal(anyAutoResultToggleOn([row({ sportId: 's1' })]), false)
  assert.equal(anyAutoResultToggleOn([row({ exchangeEnabled: true })]), false)
})

test('gateway code: market code for match odds and bookmaker, provider code for fancy (none: not asked)', () => {
  assert.equal(gatewayCodeFor(candidate()), '1.234')
  assert.equal(gatewayCodeFor(candidate({ marketType: 'bookmaker', marketCode: '9.1' })), '9.1')
  assert.equal(gatewayCodeFor(candidate({ marketType: 'fancy', marketCode: 'f-abc-48-runs' })), null)
  assert.equal(gatewayCodeFor(candidate({ marketType: 'fancy', providerMarketCode: '  ' })), null)
  assert.equal(gatewayCodeFor(candidate({ marketType: 'fancy', providerMarketCode: '7781' })), '7781')
  assert.equal(gatewayCodeFor(candidate({ marketType: 'other' })), null)
})

test('decision: an exchange winner names the runner of this market by selection code', () => {
  const d = decideAutoResult(candidate(), { eventId: '35000001', marketId: '1.234', marketType: 'exchange', resultAvailable: true, action: 'settle', winningSelectionId: '5728188' }, runners)
  assert.deepEqual(d, { kind: 'declare', input: {
    sportId: 's1', leagueId: 'l1', eventId: 'e1', marketId: 'm1', marketType: 'exchange', idempotencyKey: 'auto:m1:1', runnerId: 'r-a',
  } })
  const bm = decideAutoResult(candidate({ marketType: 'bookmaker', marketCode: '9.1' }), { marketId: '9.1', marketType: 'bookmaker', resultAvailable: true, action: 'settle', winningSelectionId: 5728189 }, runners)
  assert.equal(bm.kind === 'declare' && bm.input.runnerId, 'r-b', 'a numeric selection id is compared as text')
  assert.equal(bm.kind === 'declare' && bm.input.marketType, 'bookmaker')
})

test('decision: skips for anything that is not an explicit, matching answer', () => {
  const ok = { eventId: '35000001', marketId: '1.234', marketType: 'exchange', resultAvailable: true, action: 'settle', winningSelectionId: '5728188' }
  const reason = (answer: any, r = runners, c = candidate()) => { const d = decideAutoResult(c, answer, r); return d.kind === 'skip' ? d.reason : 'declared' }
  assert.equal(reason(undefined), 'no_answer')
  assert.equal(reason({ ...ok, winningSelectionId: '999' }), 'winning_runner_not_found')
  assert.equal(reason(ok, []), 'winning_runner_not_found')
  assert.equal(reason({ ...ok, winningSelectionId: null }), 'winning_selection_missing')
  assert.equal(reason({ ...ok, resultAvailable: false, action: null, reason: 'market_not_terminal' }), 'market_not_terminal')
  assert.equal(reason({ ...ok, resultAvailable: false, action: null, reason: null }), 'result_not_available')
  assert.equal(reason({ ...ok, resultAvailable: 'true' }), 'result_not_available')
  assert.equal(reason({ ...ok, action: null }), 'unsupported_action')
  assert.equal(reason({ ...ok, action: 'settled' }), 'unsupported_action')
  assert.equal(reason({ ...ok, marketType: 'bookmaker' }), 'market_type_mismatch')
  assert.equal(reason({ ...ok, marketId: '1.999' }), 'answer_market_mismatch')
  assert.equal(reason({ ...ok, eventId: '1' }), 'answer_event_mismatch')
  assert.equal(reason(ok, runners, candidate({ marketType: 'fancy' })), 'no_gateway_code')
  assert.equal(reason(ok, runners, candidate({ marketType: 'other' })), 'unsupported_market_type')
  assert.equal(reason(ok), 'declared')
})

test('decision: void declares VOID the way the Manual Results screen does, for every type', () => {
  for (const c of [candidate(), candidate({ marketType: 'bookmaker' }), candidate({ marketType: 'fancy', providerMarketCode: '1.234' })]) {
    const d = decideAutoResult(c, { marketId: '1.234', resultAvailable: true, action: 'void' }, runners)
    assert.equal(d.kind, 'declare')
    if (d.kind !== 'declare') return
    assert.equal(d.input.selectionName, 'VOID')
    assert.equal(d.input.runnerId, undefined)
    assert.equal(d.input.result, undefined)
  }
})

test('decision: fancy runs are a non-negative number string, declared with the market name', () => {
  const fancy = candidate({ marketType: 'fancy', marketCode: 'f-x', providerMarketCode: '7781', marketName: '6 over runs IND' })
  const answer = { marketId: '7781', marketType: 'fancy', resultAvailable: true, action: 'settle' }
  const d = decideAutoResult(fancy, { ...answer, result: '48' }, [])
  assert.equal(d.kind, 'declare')
  if (d.kind === 'declare') {
    assert.equal(d.input.selectionName, '6 over runs IND')
    assert.equal(d.input.result, '48')
    assert.equal(d.input.runnerId, undefined)
  }
  for (const [result, ok] of [['0', true], ['12.5', true], ['-1', false], ['abc', false], ['', false], [48, false], ['1e3', false], [null, false]] as const) {
    assert.equal(decideAutoResult(fancy, { ...answer, result }, []).kind, ok ? 'declare' : 'skip', `result ${String(result)}`)
  }
  const unnamed = decideAutoResult({ ...fancy, marketName: ' ' }, { ...answer, result: '4' }, [])
  assert.deepEqual(unnamed, { kind: 'skip', reason: 'fancy_market_name_missing' })
})

test('rolled back: an active result stops it; the same outcome as a rolled-back result is skipped; a different one is declared', () => {
  const answer = { marketId: '1.234', marketType: 'exchange', resultAvailable: true, action: 'settle', winningSelectionId: '5728188' }
  const reason = (history: MarketResultHistoryRow[], a: any = answer, c = candidate()) => {
    const d = decideAutoResult(c, a, runners, history); return d.kind === 'skip' ? d.reason : d.input.idempotencyKey
  }
  assert.equal(reason([rolledBack({ runnerId: 'r-a' }), rolledBack({ runnerId: 'r-b', rolledBackAt: null })]), 'active_result_exists')
  assert.equal(reason([rolledBack({ runnerId: 'r-a' })]), 'same_as_rolled_back')
  assert.equal(reason([rolledBack({ runnerId: 'r-b' })]), 'auto:m1:2', 'a corrected winner is declared, with a fresh key')
  assert.equal(reason([rolledBack({ runnerId: 'r-b' }), rolledBack({ selectionName: 'VOID' })]), 'auto:m1:3')
  // VOID and VOID (CANCELLED / SUSPENDED void every bet as well).
  const voidAnswer = { marketId: '1.234', resultAvailable: true, action: 'void' }
  assert.equal(reason([rolledBack({ selectionName: 'VOID' })], voidAnswer), 'same_as_rolled_back')
  assert.equal(reason([rolledBack({ selectionName: 'CANCELLED' })], voidAnswer), 'same_as_rolled_back')
  assert.equal(reason([rolledBack({ runnerId: 'r-a' })], voidAnswer), 'auto:m1:2')
  assert.equal(reason([rolledBack({ selectionName: 'VOID' })]), 'auto:m1:2', 'a winner after a rolled-back void')
  // Fancy: the same runs value, compared as numbers (the column is numeric(18,2)).
  const fancy = candidate({ marketType: 'fancy', providerMarketCode: '7781', marketName: '6 over runs' })
  const runs = (value: string) => ({ marketId: '7781', marketType: 'fancy', resultAvailable: true, action: 'settle', result: value })
  assert.equal(reason([rolledBack({ selectionName: '6 over runs', result: '48.00' })], runs('48'), fancy), 'same_as_rolled_back')
  assert.equal(reason([rolledBack({ selectionName: '6 over runs', result: '47.00' })], runs('48'), fancy), 'auto:m1:2')
})

test('rolled back: the idempotency key is never one an earlier row carries', () => {
  const history = [rolledBack({ runnerId: 'r-b', idempotencyKey: 'auto:m1:1' })]
  assert.equal(autoIdempotencyKey('m1', history), 'auto:m1:2')
  const input = { sportId: 's1', leagueId: 'l1', eventId: 'e1', marketId: 'm1', marketType: 'exchange' as const, runnerId: 'r-a', idempotencyKey: 'auto:m1:1' }
  assert.equal(autoDeclareBlockedBy(input, history), 'idempotency_key_used')
  assert.equal(autoDeclareBlockedBy({ ...input, idempotencyKey: 'auto:m1:2' }, history), null)
  assert.equal(sameOutcome({ ...input, runnerId: undefined, selectionName: 'VOID' }, rolledBack({ runnerId: 'r-a' })), false)
})

test('batching: one call per event, at most N events, rotating across ticks; codes capped at 200 and rotated', () => {
  const cursor = newAutoResultPlanCursor()
  const list = ['30', '10', '20'].flatMap((event) => [1, 2].map((n) => candidate({ marketId: `${event}-${n}`, marketCode: `${event}.${n}`, eventCode: event })))
  const first = planAutoResultBatches(list, cursor, 2)
  assert.deepEqual(first.map((b) => [b.eventCode, b.codes]), [['10', ['10.1', '10.2']], ['20', ['20.1', '20.2']]])
  const second = planAutoResultBatches(list, cursor, 2)
  assert.deepEqual(second.map((b) => b.eventCode), ['30', '10'], 'the next tick starts after the last event asked')
  // Fancy without a provider code never reaches a batch.
  assert.deepEqual(planAutoResultBatches([candidate({ marketType: 'fancy' })], newAutoResultPlanCursor(), 5), [])

  const many = Array.from({ length: MAX_CODES_PER_CALL + 50 }, (_, i) => candidate({ marketId: `m${i}`, marketCode: `1.${String(i).padStart(4, '0')}` }))
  const c2 = newAutoResultPlanCursor()
  const a = planAutoResultBatches(many, c2, 25)[0]
  const b = planAutoResultBatches(many, c2, 25)[0]
  assert.equal(a.codes.length, MAX_CODES_PER_CALL)
  assert.equal(b.codes[0], '1.0200', 'the next call starts where the last one stopped')
  assert.equal(new Set([...a.codes, ...b.codes]).size, MAX_CODES_PER_CALL + 50, 'every code is asked across two ticks')
})

test('kill switch: SPORTS_AUTO_RESULTS_WORKER=off, or the older ..._ENABLED=false; on by default', () => {
  assert.equal(sportsAutoResultsWorkerEnabled({}), true)
  assert.equal(sportsAutoResultsWorkerEnabled({ SPORTS_AUTO_RESULTS_WORKER: 'off' }), false)
  assert.equal(sportsAutoResultsWorkerEnabled({ SPORTS_AUTO_RESULTS_WORKER: 'OFF ' }), false)
  assert.equal(sportsAutoResultsWorkerEnabled({ SPORTS_AUTO_RESULTS_WORKER: 'false' }), false)
  assert.equal(sportsAutoResultsWorkerEnabled({ SPORTS_AUTO_RESULTS_WORKER_ENABLED: 'false' }), false)
  assert.equal(sportsAutoResultsWorkerEnabled({ SPORTS_AUTO_RESULTS_WORKER: 'on', SPORTS_AUTO_RESULTS_WORKER_ENABLED: 'false' }), true)
  assert.equal(sportsAutoResultsWorkerEnabled({ SPORTS_AUTO_RESULTS_WORKER: 'on' }), true)
})
