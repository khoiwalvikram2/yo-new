/**
 * The player's wallet ledger (wallet_ledger, the admin profile's Ledger tab) through a sports result, its rollback
 * and the re-declared result (owner 2026-12-16: "rollback krk fir se result dala jata hai us sence me balance match
 * nhi hote hai").
 *
 * Sports rows carry the player's available balance, cash − exposure. Two things must hold after every step:
 *   - the chain: each row's balance_before is the previous row's balance_after;
 *   - the last row's balance_after is the wallet's cash − exposure right now.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts), inside a transaction that is
 * always rolled back.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/services/sports/__tests__/sportsLedgerChain.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { settleSportsBetsForResult, reverseSportsBetSettlements, recalculateUserExposure } = await import('../sportsSettlementService.js')
const { voidBetWithRefund, cancelBet } = await import('../../../repos/sports/sportsBetsRepo.js')
const { createWalletLedgerEntry } = await import('@shared/services/walletLedgerService.js')
const { sportsMutationResolvers } = await import('../../../domains/sports/resolvers/mutations.js')
const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js')
test.before(() => guard(pool))
test.after(async () => { await closeRedisEmitter(); await pool.end() })
test.afterEach(() => mock.restoreAll())

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000)

/** One event: a three-runner match-odds market (A, B, Draw) and two fancy markets that are one line (same name). */
async function sportsEvent(tx: any) {
  const code = 'lc-' + randomUUID()
  const [sport] = await tx.insert(t.sportsTable).values({ sportCode: code, key: code, name: 'Ledger QA sport' }).returning()
  const [league] = await tx.insert(t.sportsLeaguesTable).values({ sportId: sport.id, leagueCode: code, key: code, name: 'Ledger QA league' }).returning()
  const [event] = await tx.insert(t.sportsEventsTable).values({ leagueId: league.id, eventCode: code, key: code, name: 'Ledger QA event' }).returning()
  const [odds] = await tx.insert(t.sportsMarketsTable).values({ eventId: event.id, marketCode: `${code}-mo`, name: 'Match Odds', type: 'match_odds' }).returning()
  const runner = async (selectionCode: string, name: string) =>
    (await tx.insert(t.sportsRunnersTable).values({ marketId: odds.id, selectionCode, name }).returning())[0]
  const a = await runner('A', 'Team A')
  const b = await runner('B', 'Team B')
  await runner('D', 'The Draw')
  const fancy = async (n: number) => {
    const [market] = await tx.insert(t.sportsMarketsTable).values({ eventId: event.id, marketCode: `${code}-f${n}`, name: '20 Over Runs', type: 'fancy' }).returning()
    const [line] = await tx.insert(t.sportsRunnersTable).values({ marketId: market.id, selectionCode: `line-${n}`, name: '20 Over Runs' }).returning()
    return { ...market, lineRunnerId: line.id }
  }
  return { sport, league, event, odds, a, b, fancy1: await fancy(1), fancy2: await fancy(2) }
}
type SportsEvent = Awaited<ReturnType<typeof sportsEvent>>

async function setup(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  const [wallet] = await tx.update(t.wallets).set({ cash: '1000', exposure: '0' }).where(eq(t.wallets.userId, player.id)).returning()
  // The opening deposit row the chain starts from.
  await createWalletLedgerEntry(tx, {
    tenant: f.tenant, walletId: wallet.id, userId: player.id, walletType: 'cash', category: 'deposit', direction: 'credit',
    amount: 1000, balanceBefore: 0, balanceAfter: 1000, description: 'Deposit',
  })
  const ev = await sportsEvent(tx)
  routeDbToTransaction(mock, db, tx)
  return { f, player, wallet, ev }
}

/** What the player site does on placement (sportsBetPlacementTx): insert the bets, recalculate exposure, one row. */
async function place(tx: any, ctx: Awaited<ReturnType<typeof setup>>, bets: Array<{ market: any; runnerId?: string | null; selectionId: string; side: 'back' | 'lay'; price: number; stake: number; oddsSize?: number }>) {
  const { f, player, wallet, ev } = ctx
  const rows = []
  for (const b of bets) {
    const liability = b.side === 'back' ? b.stake : b.oddsSize != null ? b.stake * (b.oddsSize / 100) : b.stake * (b.price - 1)
    const [row] = await tx.insert(t.sportsBets).values({
      tenant: f.tenant, whitelabelId: f.tenant, userId: player.id, sportId: ev.sport.id, leagueId: ev.league.id, marketId: b.market.id,
      eventId: ev.event.id, runnerId: b.runnerId ?? null, selectionId: b.selectionId, side: b.side, price: String(b.price), size: String(b.stake),
      stake: String(b.stake), liability: String(liability), status: 'matched', matchedAt: new Date(), currency: 'INR',
      oddsSize: b.oddsSize != null ? String(b.oddsSize) : null,
    }).returning()
    rows.push(row)
  }
  const [before] = await tx.select().from(t.wallets).where(eq(t.wallets.id, wallet.id))
  await recalculateUserExposure(player.id, f.tenant, tx)
  const [after] = await tx.select().from(t.wallets).where(eq(t.wallets.id, wallet.id))
  const cash = Number(before.cash), oldExposure = Number(before.exposure), newExposure = Number(after.exposure)
  if (newExposure !== oldExposure) {
    await createWalletLedgerEntry(tx, {
      tenant: f.tenant, walletId: wallet.id, userId: player.id, walletType: 'cash', category: 'sports_bet',
      direction: newExposure > oldExposure ? 'debit' : 'credit', amount: Math.abs(newExposure - oldExposure),
      balanceBefore: cash - oldExposure, balanceAfter: cash - newExposure, description: 'Sports bet (exposure)',
    })
  }
  return rows
}

async function declare(tx: any, tenant: string, ev: SportsEvent, market: any, marketType: 'exchange' | 'fancy', data: { runnerId?: string | null; selectionName?: string | null; result?: string | null }, declaredAt: Date) {
  const [row] = await tx.insert(t.sportsResultsTable).values({
    tenant, whitelabelId: tenant, sportId: ev.sport.id, leagueId: ev.league.id, eventId: ev.event.id, marketId: market.id,
    marketType, runnerId: data.runnerId ?? null, selectionName: data.selectionName ?? null, result: data.result ?? null,
    declaredBy: 'ledger-qa', declaredAt,
  }).returning()
  return row
}

/** The two rules above, with the rows in the message so a failure shows where the chain went wrong. */
async function assertLedger(tx: any, ctx: Awaited<ReturnType<typeof setup>>, step: string) {
  const rows = await tx.select().from(t.walletLedger).where(eq(t.walletLedger.walletId, ctx.wallet.id)).orderBy(t.walletLedger.id)
  const [w] = await tx.select().from(t.wallets).where(eq(t.wallets.id, ctx.wallet.id))
  const available = Number(w.cash) - Number(w.exposure)
  const trail = rows.map((r: any) => `${r.description}: ${r.balanceBefore} ${r.direction} ${r.amount} = ${r.balanceAfter}`).join('\n  ')
  const breaks = rows.slice(1).filter((r: any, i: number) => Math.abs(Number(r.balanceBefore) - Number(rows[i].balanceAfter)) > 0.005)
  assert.ok(breaks.length === 0, `${step}: the chain breaks at ${breaks.map((r: any) => r.description).join(', ')}\n  ${trail}`)
  const last = Number(rows[rows.length - 1].balanceAfter)
  assert.ok(Math.abs(last - available) < 0.005, `${step}: last balance_after ${last}, cash − exposure ${available} (cash ${w.cash}, exposure ${w.exposure})\n  ${trail}`)
  return { cash: Number(w.cash), exposure: Number(w.exposure) }
}

const betStatus = async (tx: any, id: string) => (await tx.select({ status: t.sportsBets.status }).from(t.sportsBets).where(eq(t.sportsBets.id, id)))[0].status

test('match odds: won, rolled back, re-declared lost', async () => {
  await rollback(db, async (tx) => {
    const ctx = await setup(tx)
    const { f, ev } = ctx
    await place(tx, ctx, [{ market: ev.odds, runnerId: ev.a.id, selectionId: 'A', side: 'back', price: 3, stake: 100 }])
    assert.deepEqual(await assertLedger(tx, ctx, 'placed'), { cash: 1000, exposure: 100 })

    const r1 = await declare(tx, f.tenant, ev, ev.odds, 'exchange', { runnerId: ev.a.id }, minutesAgo(10))
    assert.deepEqual((await settleSportsBetsForResult(r1.id, ev.odds.id, ev.event.id, 'exchange', { runnerId: ev.a.id }, f.tenant, f.tenant, tx)).errors, [])
    assert.deepEqual(await assertLedger(tx, ctx, 'won'), { cash: 1200, exposure: 0 })

    assert.deepEqual((await reverseSportsBetSettlements(r1.id, ev.odds.id, ev.event.id, f.tenant, f.tenant)).errors, [])
    assert.deepEqual(await assertLedger(tx, ctx, 'rolled back'), { cash: 1000, exposure: 100 })

    const r2 = await declare(tx, f.tenant, ev, ev.odds, 'exchange', { runnerId: ev.b.id }, minutesAgo(5))
    assert.deepEqual((await settleSportsBetsForResult(r2.id, ev.odds.id, ev.event.id, 'exchange', { runnerId: ev.b.id }, f.tenant, f.tenant, tx)).errors, [])
    assert.deepEqual(await assertLedger(tx, ctx, 're-declared lost'), { cash: 900, exposure: 0 })
    mock.restoreAll()
  })
})

test('match odds: voided, rolled back, re-declared won', async () => {
  await rollback(db, async (tx) => {
    const ctx = await setup(tx)
    const { f, ev } = ctx
    await place(tx, ctx, [{ market: ev.odds, runnerId: ev.a.id, selectionId: 'A', side: 'back', price: 2, stake: 100 }])

    const r1 = await declare(tx, f.tenant, ev, ev.odds, 'exchange', { selectionName: 'VOID' }, minutesAgo(10))
    assert.deepEqual((await settleSportsBetsForResult(r1.id, ev.odds.id, ev.event.id, 'exchange', { runnerId: null, selectionName: 'VOID' }, f.tenant, f.tenant, tx)).errors, [])
    assert.deepEqual(await assertLedger(tx, ctx, 'voided'), { cash: 1000, exposure: 0 })

    // Nothing to give back in cash, but the 100 of exposure comes back: the ledger has to say so.
    assert.deepEqual((await reverseSportsBetSettlements(r1.id, ev.odds.id, ev.event.id, f.tenant, f.tenant)).errors, [])
    assert.deepEqual(await assertLedger(tx, ctx, 'void rolled back'), { cash: 1000, exposure: 100 })

    const r2 = await declare(tx, f.tenant, ev, ev.odds, 'exchange', { runnerId: ev.a.id }, minutesAgo(5))
    assert.deepEqual((await settleSportsBetsForResult(r2.id, ev.odds.id, ev.event.id, 'exchange', { runnerId: ev.a.id }, f.tenant, f.tenant, tx)).errors, [])
    assert.deepEqual(await assertLedger(tx, ctx, 're-declared won'), { cash: 1100, exposure: 0 })
    mock.restoreAll()
  })
})

test('match odds: a level book (A and B backed, draw is the risk) settles at no P/L and is rolled back', async () => {
  await rollback(db, async (tx) => {
    const ctx = await setup(tx)
    const { f, ev } = ctx
    // A wins: +100 −100 = 0; B wins: 0; the draw: −200. Exposure 200, and either team winning is no P/L.
    await place(tx, ctx, [
      { market: ev.odds, runnerId: ev.a.id, selectionId: 'A', side: 'back', price: 2, stake: 100 },
      { market: ev.odds, runnerId: ev.b.id, selectionId: 'B', side: 'back', price: 2, stake: 100 },
    ])
    assert.deepEqual(await assertLedger(tx, ctx, 'placed'), { cash: 1000, exposure: 200 })

    const r1 = await declare(tx, f.tenant, ev, ev.odds, 'exchange', { runnerId: ev.a.id }, minutesAgo(10))
    assert.deepEqual((await settleSportsBetsForResult(r1.id, ev.odds.id, ev.event.id, 'exchange', { runnerId: ev.a.id }, f.tenant, f.tenant, tx)).errors, [])
    assert.deepEqual(await assertLedger(tx, ctx, 'settled level'), { cash: 1000, exposure: 0 })

    assert.deepEqual((await reverseSportsBetSettlements(r1.id, ev.odds.id, ev.event.id, f.tenant, f.tenant)).errors, [])
    assert.deepEqual(await assertLedger(tx, ctx, 'level result rolled back'), { cash: 1000, exposure: 200 })
    mock.restoreAll()
  })
})

test('fancy: a bet on the same line under another market id is rolled back and re-settled with the rest', async () => {
  await rollback(db, async (tx) => {
    const ctx = await setup(tx)
    const { f, ev } = ctx
    // The provider re-listed the line: one bet sits on each market id of "20 Over Runs".
    const [onFirst] = await place(tx, ctx, [{ market: ev.fancy1, runnerId: ev.fancy1.lineRunnerId, selectionId: 'line-1', side: 'back', price: 50, stake: 100, oddsSize: 100 }])
    const [onSecond] = await place(tx, ctx, [{ market: ev.fancy2, runnerId: ev.fancy2.lineRunnerId, selectionId: 'line-2', side: 'back', price: 50, stake: 100, oddsSize: 100 }])
    assert.deepEqual(await assertLedger(tx, ctx, 'placed'), { cash: 1000, exposure: 200 })

    const declared = { selectionName: '20 Over Runs', result: '55' }
    const r1 = await declare(tx, f.tenant, ev, ev.fancy1, 'fancy', declared, minutesAgo(10))
    assert.deepEqual((await settleSportsBetsForResult(r1.id, ev.fancy1.id, ev.event.id, 'fancy', declared, f.tenant, f.tenant, tx)).errors, [])
    assert.deepEqual([await betStatus(tx, onFirst.id), await betStatus(tx, onSecond.id)], ['won', 'won'])
    assert.deepEqual(await assertLedger(tx, ctx, 'fancy won'), { cash: 1200, exposure: 0 })

    // The result was wrong: both bets reopen, both profits come back out.
    assert.deepEqual((await reverseSportsBetSettlements(r1.id, ev.fancy1.id, ev.event.id, f.tenant, f.tenant)).errors, [])
    assert.deepEqual([await betStatus(tx, onFirst.id), await betStatus(tx, onSecond.id)], ['matched', 'matched'])
    assert.deepEqual(await assertLedger(tx, ctx, 'fancy rolled back'), { cash: 1000, exposure: 200 })

    const corrected = { selectionName: '20 Over Runs', result: '45' }
    const r2 = await declare(tx, f.tenant, ev, ev.fancy1, 'fancy', corrected, minutesAgo(5))
    assert.deepEqual((await settleSportsBetsForResult(r2.id, ev.fancy1.id, ev.event.id, 'fancy', corrected, f.tenant, f.tenant, tx)).errors, [])
    assert.deepEqual([await betStatus(tx, onFirst.id), await betStatus(tx, onSecond.id)], ['lost', 'lost'])
    assert.deepEqual(await assertLedger(tx, ctx, 'fancy re-declared lost'), { cash: 800, exposure: 0 })
    mock.restoreAll()
  })
})

for (const action of ['void', 'cancel'] as const) test(`admin ${action} of one open bet records the exposure it frees`, async () => {
  await rollback(db, async (tx) => {
    const ctx = await setup(tx)
    const { f, ev } = ctx
    const [bet] = await place(tx, ctx, [{ market: ev.odds, runnerId: ev.a.id, selectionId: 'A', side: 'back', price: 2, stake: 100 }])
    if (action === 'void') await voidBetWithRefund(bet.id, 'QA', f.tenant)
    else await cancelBet(bet.id, 'QA', 'ledger-qa', f.tenant)
    assert.deepEqual(await assertLedger(tx, ctx, `${action}ed`), { cash: 1000, exposure: 0 })
    mock.restoreAll()
  })
})

test('a rollback whose reversal is refused leaves the result active and says why; run again later, it goes through', async () => {
  await rollback(db, async (tx) => {
    const ctx = await setup(tx)
    const { f, ev, wallet } = ctx
    const [bet] = await place(tx, ctx, [{ market: ev.odds, runnerId: ev.a.id, selectionId: 'A', side: 'back', price: 3, stake: 100 }])
    const r1 = await declare(tx, f.tenant, ev, ev.odds, 'exchange', { runnerId: ev.a.id }, minutesAgo(10))
    assert.deepEqual((await settleSportsBetsForResult(r1.id, ev.odds.id, ev.event.id, 'exchange', { runnerId: ev.a.id }, f.tenant, f.tenant, tx)).errors, [])
    const resolverCtx = { tenant: f.tenant, whitelabel: { id: f.tenant }, user: { sub: 'ledger-qa' }, permissions: [] }
    const rolledBackAt = async () => (await tx.select({ at: t.sportsResultsTable.rolledBackAt }).from(t.sportsResultsTable).where(eq(t.sportsResultsTable.id, r1.id)))[0].at

    // The player spent the 200 won: the profit cannot come back out of cash.
    await tx.update(t.wallets).set({ cash: '150' }).where(eq(t.wallets.id, wallet.id))
    const refused = await sportsMutationResolvers.rollbackSportsResult(null, { input: { id: r1.id, reason: 'wrong winner' } }, resolverCtx)
    assert.equal(refused.success, false)
    assert.ok(/still active.*Insufficient cash to reverse profit/.test(refused.message), refused.message)
    assert.equal(await rolledBackAt(), null, 'the result is not marked rolled back')
    assert.equal(await betStatus(tx, bet.id), 'won')

    // The cash is back: the rollback runs again, reverses the bet and marks the result.
    await tx.update(t.wallets).set({ cash: '1200' }).where(eq(t.wallets.id, wallet.id))
    const done = await sportsMutationResolvers.rollbackSportsResult(null, { input: { id: r1.id, reason: 'wrong winner' } }, resolverCtx)
    assert.equal(done.success, true, done.message)
    assert.ok((await rolledBackAt()) instanceof Date, 'the result is marked rolled back')
    assert.equal(await betStatus(tx, bet.id), 'matched')
    const again = await sportsMutationResolvers.rollbackSportsResult(null, { input: { id: r1.id, reason: 'twice' } }, resolverCtx)
    assert.deepEqual(again, { success: false, message: 'Result is already rolled back' })
    mock.restoreAll()
  })
})
