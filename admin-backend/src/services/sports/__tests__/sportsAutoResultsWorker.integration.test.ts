/**
 * The sports auto-result worker (sportsAutoResultsWorker.ts) against real Postgres, with the feed gateway stubbed:
 * settings decide which markets are asked; the gateway's explicit answers are declared through the Manual Results
 * service as global 'auto-result' results and settle the bets; nothing is declared twice; a rolled-back result is
 * declared again only when the gateway's answer differs from what was rolled back; one process at a time.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts), inside a transaction that is
 * always rolled back. Never calls the real gateway.
 *
 * Run: node --env-file=admin-backend/.env <scratchpad>/qa-run.mjs --fixture src/services/sports/__tests__/sportsAutoResultsWorker.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { runSportsAutoResultsTick, SPORTS_AUTO_RESULTS_LOCK, GatewayHttpError } = await import('../sportsAutoResultsWorker.js')
const { rollbackSportsResult } = await import('../../../repos/sports/sportsResultsRepo.js')
const { reverseSportsBetSettlements } = await import('../sportsSettlementService.js')
const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js')
test.before(() => guard(pool))
test.after(async () => { await closeRedisEmitter().catch(() => {}); await pool.end() })
test.afterEach(() => mock.restoreAll())

const hoursAgo = (n: number) => new Date(Date.now() - n * 3_600_000)

type Answer = Record<string, unknown>
/** A stub gateway: answers by market code, records every call. */
function gateway(answers: Record<string, Answer> = {}) {
  const calls: { eventCode: string; codes: string[] }[] = []
  const fetchResults = async (eventCode: string, codes: string[]) => {
    calls.push({ eventCode, codes: [...codes] })
    return codes.filter((code) => answers[code]).map((code) => ({ eventId: eventCode, marketId: code, ...answers[code] }))
  }
  return { calls, fetchResults, answers }
}
const settle = (marketType: string, winningSelectionId: string) => ({ marketType, resultAvailable: true, action: 'settle', winningSelectionId, status: 'CLOSED', reason: null })
const voided = (marketType: string) => ({ marketType, resultAvailable: true, action: 'void', status: 'CLOSED', reason: null })

function quietLog() {
  const lines: string[] = []
  return { lines, log: { info: (m: string) => lines.push(m), warn: (m: string) => lines.push(m), debug: (m: string) => lines.push(m) } }
}

async function cricket(tx: any) {
  const [existing] = await tx.select().from(t.sportsTable).where(eq(t.sportsTable.sportCode, '4'))
  if (existing) return existing
  const [sport] = await tx.insert(t.sportsTable).values({ sportCode: '4', key: 'auto-qa-cricket-' + randomUUID(), name: 'Cricket (auto-result QA)' }).returning()
  return sport
}

async function world(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  await tx.update(t.wallets).set({ cash: '10000', exposure: '0' }).where(eq(t.wallets.userId, player.id))
  const sport = await cricket(tx)
  const code = 'ar-' + randomUUID().slice(0, 18)
  const [league] = await tx.insert(t.sportsLeaguesTable).values({ sportId: sport.id, leagueCode: code, key: code, name: 'Auto-result QA league' }).returning()
  async function event(startTime: Date | null) {
    const eventCode = 'ar-ev-' + randomUUID().slice(0, 18)
    const [row] = await tx.insert(t.sportsEventsTable).values({ leagueId: league.id, eventCode, key: eventCode, name: 'Auto-result QA event', startTime }).returning()
    return row
  }
  async function market(ev: any, type = 'match_odds', over: Record<string, unknown> = {}) {
    const marketCode = 'ar-mk-' + randomUUID().slice(0, 18)
    const [m] = await tx.insert(t.sportsMarketsTable).values({ eventId: ev.id, marketCode, name: type === 'fancy' ? '6 over runs QA ' + marketCode : 'Match Odds', type, ...over }).returning()
    const [a] = await tx.insert(t.sportsRunnersTable).values({ marketId: m.id, selectionCode: type === 'fancy' ? '1-' + m.name : '5728188', name: 'Team A' }).returning()
    const [b] = type === 'fancy' ? [null] : await tx.insert(t.sportsRunnersTable).values({ marketId: m.id, selectionCode: '5728189', name: 'Team B' }).returning()
    return { m, a, b, ev }
  }
  async function bet(mk: any, over: Record<string, unknown> = {}) {
    const fancy = mk.m.type === 'fancy'
    const [row] = await tx.insert(t.sportsBets).values({
      tenant: f.tenant, whitelabelId: f.tenant, userId: player.id, sportId: sport.id, leagueId: league.id, marketId: mk.m.id,
      eventId: mk.ev.id, runnerId: mk.a.id, selectionId: fancy ? mk.a.selectionCode : mk.a.selectionCode, side: 'back',
      price: fancy ? '45' : '2', size: '100', stake: '100', liability: '100', oddsSize: fancy ? '100' : null,
      status: 'matched', matchedAt: new Date(), currency: 'INR', ...over,
    }).returning()
    return row
  }
  async function settings(over: Record<string, unknown>) {
    await tx.insert(t.sportsAutoResultsTable).values({ tenant: 'default', whitelabelId: 'default', createdBy: 'auto-qa', updatedBy: 'auto-qa', ...over })
  }
  const betStatus = async (id: string) => (await tx.select().from(t.sportsBets).where(eq(t.sportsBets.id, id)))[0].status
  const results = async (marketId: string) => tx.select().from(t.sportsResultsTable).where(eq(t.sportsResultsTable.marketId, marketId))
  return { f, player, sport, league, event, market, bet, settings, betStatus, results }
}

test('settings on: a finished match odds market is declared as a global auto-result and its bets settle; nothing twice', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx)
    const started = await w.event(hoursAgo(3))
    const mo = await w.market(started)
    const won = await w.bet(mo)
    const lost = await w.bet(mo, { runnerId: mo.b.id, selectionId: mo.b.selectionCode })
    // Not candidates: an event that has not started, one that started more than 7 days ago, a market without open bets.
    const future = await w.market(await w.event(new Date(Date.now() + 3_600_000)))
    await w.bet(future)
    const old = await w.market(await w.event(hoursAgo(24 * 8)))
    await w.bet(old)
    const idle = await w.market(started)
    await w.settings({ sportId: w.sport.id, exchangeEnabled: true })
    routeDbToTransaction(mock, db, tx)

    const gw = gateway({ [mo.m.marketCode]: settle('exchange', '5728188'), [future.m.marketCode]: settle('exchange', '5728188'), [old.m.marketCode]: settle('exchange', '5728188') })
    const q = quietLog()
    const first = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.equal(first.skippedTick, null)
    assert.equal(first.declared, 1, q.lines.join('\n'))
    assert.equal(first.errors, 0, first.errorMessages.join('\n'))
    assert.deepEqual(gw.calls, [{ eventCode: started.eventCode, codes: [mo.m.marketCode] }], 'only the started market with open bets is asked')

    const [result] = await w.results(mo.m.id)
    assert.equal(result.declaredBy, 'auto-result')
    assert.equal(result.isGlobal, true)
    assert.equal(result.tenant, 'default')
    assert.equal(result.runnerId, mo.a.id)
    assert.equal(result.marketType, 'exchange')
    assert.equal(result.idempotencyKey, `auto:${mo.m.id}:1`)
    assert.equal(result.rolledBackAt, null)
    assert.equal(await w.betStatus(won.id), 'won')
    assert.equal(await w.betStatus(lost.id), 'lost')
    assert.deepEqual(await w.results(idle.m.id), [])
    const [audit] = await tx.select().from(t.auditLogs).where(eq(t.auditLogs.resourceId, result.id))
    assert.equal(audit?.actorId, 'auto-result')

    const second = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.equal(second.declared, 0)
    assert.equal(second.candidates, 0)
    assert.equal(gw.calls.length, 1, 'the declared market is not asked again')
    assert.equal((await w.results(mo.m.id)).length, 1)
    mock.restoreAll()
  })
})

test('settings off: nothing is asked or declared (no row; a row with the type off; an event row turning a sport row off)', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx)
    const ev = await w.event(hoursAgo(2))
    const mo = await w.market(ev)
    const bet = await w.bet(mo)
    routeDbToTransaction(mock, db, tx)
    const gw = gateway({ [mo.m.marketCode]: settle('exchange', '5728188') })
    const q = quietLog()

    const none = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.equal(none.skippedTick, 'no_settings')

    await w.settings({ sportId: w.sport.id, exchangeEnabled: false, bookmakerEnabled: true })
    const typeOff = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.deepEqual([typeOff.skippedTick, typeOff.candidates, typeOff.declared], [null, 0, 0])

    await tx.update(t.sportsAutoResultsTable).set({ exchangeEnabled: true }).where(eq(t.sportsAutoResultsTable.sportId, w.sport.id))
    await w.settings({ sportId: w.sport.id, leagueId: w.league.id, eventId: ev.id, exchangeEnabled: false, fancyEnabled: true })
    const eventOff = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.deepEqual([eventOff.candidates, eventOff.declared], [0, 0])

    assert.equal(gw.calls.length, 0)
    assert.deepEqual(await w.results(mo.m.id), [])
    assert.equal(await w.betStatus(bet.id), 'matched')
    mock.restoreAll()
  })
})

test('rolled back: the same answer is not declared again; a different answer is; an active result is never touched', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx)
    const ev = await w.event(hoursAgo(2))
    const mo = await w.market(ev)
    const bet = await w.bet(mo)
    // A market that already has an active (manual) result, with a bet still open.
    const manual = await w.market(ev)
    const manualBet = await w.bet(manual)
    await tx.insert(t.sportsResultsTable).values({
      tenant: 'default', whitelabelId: 'default', isGlobal: true, sportId: w.sport.id, leagueId: w.league.id, eventId: ev.id,
      marketId: manual.m.id, marketType: 'exchange', runnerId: manual.b.id, declaredBy: 'manual-qa',
    })
    await w.settings({ sportId: w.sport.id, exchangeEnabled: true })
    routeDbToTransaction(mock, db, tx)
    const gw = gateway({ [mo.m.marketCode]: settle('exchange', '5728188'), [manual.m.marketCode]: settle('exchange', '5728188') })
    const q = quietLog()

    assert.equal((await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })).declared, 1)
    assert.ok(gw.calls.every((call) => !call.codes.includes(manual.m.marketCode)), 'a market with an active result is not asked')
    assert.equal(await w.betStatus(manualBet.id), 'matched')
    assert.deepEqual((await w.results(manual.m.id)).length, 1)

    // The admin rolls the auto result back (the rollbackSportsResult mutation's two steps).
    const [declared] = await w.results(mo.m.id)
    const admin = { tenant: 'default', whitelabelId: 'default', actorId: 'admin-qa' }
    await rollbackSportsResult({ id: declared.id, reason: 'wrong winner' }, admin)
    const reversed = await reverseSportsBetSettlements(declared.id, mo.m.id, ev.id, 'default', 'default', { isGlobal: true })
    assert.deepEqual(reversed.errors, [])
    assert.equal(await w.betStatus(bet.id), 'matched', 'the rollback reopened the bet')

    // The gateway still says the same: not declared again (it would undo the rollback).
    const same = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.equal(same.declared, 0)
    assert.ok(q.lines.some((line) => line.includes(mo.m.id) && line.includes('same_as_rolled_back')), q.lines.join('\n'))
    assert.equal((await w.results(mo.m.id)).length, 1)
    assert.equal(await w.betStatus(bet.id), 'matched')

    // The gateway corrects itself: the other runner won. Declared, with a fresh idempotency key.
    gw.answers[mo.m.marketCode] = settle('exchange', '5728189')
    const corrected = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.equal(corrected.declared, 1, corrected.errorMessages.join('\n'))
    const rows = await w.results(mo.m.id)
    const active = rows.filter((row: any) => !row.rolledBackAt)
    assert.equal(rows.length, 2)
    assert.equal(active.length, 1)
    assert.equal(active[0].runnerId, mo.b.id)
    assert.equal(active[0].idempotencyKey, `auto:${mo.m.id}:2`)
    assert.equal(active[0].declaredBy, 'auto-result')
    assert.equal(await w.betStatus(bet.id), 'lost')

    // And now it has an active result again: nothing more.
    const after = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.equal(after.declared, 0)
    assert.equal((await w.results(mo.m.id)).length, 2)
    mock.restoreAll()
  })
})

test('void voids the bets; a winner we have no runner for is skipped; a failing gateway call does not stop other events', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx)
    const voidMarket = await w.market(await w.event(hoursAgo(2)))
    const voidBet = await w.bet(voidMarket)
    const unknown = await w.market(await w.event(hoursAgo(2)))
    const unknownBet = await w.bet(unknown)
    const broken = await w.market(await w.event(hoursAgo(2)))
    await w.bet(broken)
    await w.settings({ sportId: w.sport.id, exchangeEnabled: true })
    routeDbToTransaction(mock, db, tx)
    const gw = gateway({ [voidMarket.m.marketCode]: voided('exchange'), [unknown.m.marketCode]: settle('exchange', '999999') })
    const fetchResults = async (eventCode: string, codes: string[]) => {
      if (eventCode === broken.ev.eventCode) throw new Error('gateway timeout (stub)')
      return gw.fetchResults(eventCode, codes)
    }
    const q = quietLog()
    const tick = await runSportsAutoResultsTick({ fetchResults, log: q.log })
    assert.equal(tick.declared, 1)
    assert.equal(tick.skipped, 1)
    assert.equal(tick.errors, 1)
    assert.equal(tick.eventsPolled, 3)

    const [voidResult] = await w.results(voidMarket.m.id)
    assert.equal(voidResult.selectionName, 'VOID')
    assert.equal(voidResult.runnerId, null)
    assert.equal(voidResult.result, null)
    assert.equal(await w.betStatus(voidBet.id), 'void')

    assert.deepEqual(await w.results(unknown.m.id), [])
    assert.equal(await w.betStatus(unknownBet.id), 'matched')
    assert.ok(q.lines.some((line) => line.includes(unknown.m.id) && line.includes('winning_runner_not_found')), q.lines.join('\n'))
    mock.restoreAll()
  })
})

test('fancy: asked by its provider market code and declared with the runs; a fancy market without one is never asked', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx)
    const ev = await w.event(hoursAgo(1))
    const providerCode = String(Math.floor(Math.random() * 1e9))
    const fancy = await w.market(ev, 'fancy', { providerMarketCode: providerCode })
    const back = await w.bet(fancy)
    const lay = await w.bet(fancy, { side: 'lay' })
    const legacy = await w.market(ev, 'fancy')
    const legacyBet = await w.bet(legacy)
    await w.settings({ sportId: w.sport.id, exchangeEnabled: false, fancyEnabled: true })
    routeDbToTransaction(mock, db, tx)
    const gw = gateway({ [providerCode]: { marketType: 'fancy', resultAvailable: true, action: 'settle', result: '48', status: 'CLOSED', reason: null } })
    const q = quietLog()
    const tick = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.equal(tick.declared, 1, [...tick.errorMessages, ...q.lines].join('\n'))
    assert.equal(tick.withoutGatewayCode, 1)
    assert.deepEqual(gw.calls, [{ eventCode: ev.eventCode, codes: [providerCode] }])

    const [result] = await w.results(fancy.m.id)
    assert.equal(result.marketType, 'fancy')
    assert.equal(result.selectionName, fancy.m.name)
    assert.equal(Number(result.result), 48)
    assert.equal(result.declaredBy, 'auto-result')
    assert.equal(await w.betStatus(back.id), 'won', 'back at 45, 48 runs')
    assert.equal(await w.betStatus(lay.id), 'lost')
    assert.deepEqual(await w.results(legacy.m.id), [])
    assert.equal(await w.betStatus(legacyBet.id), 'matched')
    mock.restoreAll()
  })
})

test('fancy: bets placed by the player sites (selection_id = the line id, not the market name) settle', async () => {
  // user/user01/user02 send the fancy line id as selectionId (GAMX 2026-12-13: '3408322' on "20 Over MLR"). The fancy
  // settlement filtered bets by selection_id containing the market name, so a declared result settled 0 bets.
  await rollback(db, async (tx) => {
    const w = await world(tx)
    const ev = await w.event(hoursAgo(1))
    const providerCode = String(Math.floor(Math.random() * 1e9))
    const fancy = await w.market(ev, 'fancy', { providerMarketCode: providerCode })
    const back = await w.bet(fancy, { selectionId: providerCode })
    const lay = await w.bet(fancy, { selectionId: providerCode, side: 'lay' })
    const otherLine = await w.market(ev, 'fancy')
    const otherBet = await w.bet(otherLine, { selectionId: '999' + providerCode })
    await w.settings({ sportId: w.sport.id, exchangeEnabled: false, fancyEnabled: true })
    routeDbToTransaction(mock, db, tx)
    const gw = gateway({ [providerCode]: { marketType: 'fancy', resultAvailable: true, action: 'settle', result: '163', status: 'CLOSED', reason: null } })
    const q = quietLog()
    const tick = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
    assert.equal(tick.declared, 1, [...tick.errorMessages, ...q.lines].join('\n'))
    assert.equal(await w.betStatus(back.id), 'won', 'back at 45, 163 runs')
    assert.equal(await w.betStatus(lay.id), 'lost')
    assert.equal(await w.betStatus(otherBet.id), 'matched', 'another fancy line of the same event is not touched')
    mock.restoreAll()
  })
})

test('one process at a time: a tick while another holds the lock, or runs here, does nothing', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx)
    const mo = await w.market(await w.event(hoursAgo(2)))
    const bet = await w.bet(mo)
    await w.settings({ sportId: w.sport.id, exchangeEnabled: true })
    routeDbToTransaction(mock, db, tx)
    const gw = gateway({ [mo.m.marketCode]: settle('exchange', '5728188') })
    const q = quietLog()

    const other = await pool.connect()
    try {
      const held = await other.query('select pg_try_advisory_lock(hashtext($1::text)) as locked', [SPORTS_AUTO_RESULTS_LOCK])
      assert.equal(held.rows[0].locked, true)
      const blocked = await runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log })
      assert.equal(blocked.skippedTick, 'locked')
      assert.equal(gw.calls.length, 0)
      assert.equal(await w.betStatus(bet.id), 'matched')
    } finally {
      await other.query('select pg_advisory_unlock(hashtext($1::text))', [SPORTS_AUTO_RESULTS_LOCK])
      other.release()
    }

    const [a, b] = await Promise.all([
      runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log }),
      runSportsAutoResultsTick({ fetchResults: gw.fetchResults, log: q.log }),
    ])
    assert.deepEqual([a.skippedTick, b.skippedTick].sort(), [null, 'busy'].sort())
    assert.equal(a.declared + b.declared, 1)
    assert.equal(gw.calls.length, 1)
    assert.equal((await w.results(mo.m.id)).length, 1)
    assert.equal(await w.betStatus(bet.id), 'won')
    mock.restoreAll()
  })
})

test('an in-progress event answering 503 for the whole call is asked one code per call; the refused code is parked', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx)
    const live = await w.event(hoursAgo(1))
    const done = await w.market(live)
    const doneBet = await w.bet(done)
    const open = await w.market(live)
    await w.bet(open)
    const bad = await w.market(live)
    await w.bet(bad)
    // Another event the gateway refuses as a whole, code by code too: nothing parked, counted as an error.
    const down = await w.event(hoursAgo(1))
    const downA = await w.market(down)
    await w.bet(downA)
    const downB = await w.market(down)
    await w.bet(downB)
    await w.settings({ sportId: w.sport.id, exchangeEnabled: true })
    routeDbToTransaction(mock, db, tx)

    const calls: { eventCode: string; codes: string[] }[] = []
    const fetchResults = async (eventCode: string, codes: string[]) => {
      calls.push({ eventCode, codes: [...codes] })
      if (eventCode === down.eventCode) throw new GatewayHttpError(503, 'Service unavailable')
      if (codes.includes(bad.m.marketCode)) throw new GatewayHttpError(503, 'Conflicting provider result identifiers')
      return codes.map((code) => code === done.m.marketCode
        ? { eventId: eventCode, marketId: code, ...settle('exchange', '5728188') }
        : { eventId: eventCode, marketId: code, marketType: 'exchange', resultAvailable: false, action: null, reason: 'market_not_terminal' })
    }
    const q = quietLog()
    const first = await runSportsAutoResultsTick({ fetchResults, log: q.log })
    assert.equal(first.declared, 1, [...first.errorMessages, ...q.lines].join('\n'))
    assert.equal(first.parkedCodes, 1)
    assert.equal(first.singleCodeCalls, 3 + 2)
    assert.equal(first.errors, 1, 'the event refused as a whole')
    assert.equal(await w.betStatus(doneBet.id), 'won')
    assert.deepEqual(await w.results(bad.m.id), [])
    for (const call of calls.filter((c) => c.eventCode === live.eventCode).slice(1)) assert.equal(call.codes.length, 1)

    calls.length = 0
    const second = await runSportsAutoResultsTick({ fetchResults, log: q.log })
    const liveCalls = calls.filter((c) => c.eventCode === live.eventCode)
    assert.deepEqual(liveCalls, [{ eventCode: live.eventCode, codes: [open.m.marketCode] }], 'the parked code is left out, so the call goes through')
    assert.equal(second.declared, 0)
    assert.ok(q.lines.some((line) => line.includes(bad.m.id) && line.includes('gateway_code_parked')), q.lines.join('\n'))
    mock.restoreAll()
  })
})
