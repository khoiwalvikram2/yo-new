import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, eq as eqOp } from 'drizzle-orm'
import { eq, fixture, isolateDatabase, rollback, routeDbToTransaction, t } from '../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const { loadQtechGwRound, resolveQtechRound } = await import('./qtechResolveService.js')
test.before(() => guard(pool))
test.after(async () => { await pool.end() })
test.afterEach(() => mock.restoreAll())

// A Super Admin settles or voids a QTech round QT left open (owner 2026-12-14). On the isolated QA
// database; every test is rolled back.

const QT = 'qtechcasino'
const uid = () => randomUUID().slice(0, 8)
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000)

async function qtGame(tx: any) {
  await tx.insert(t.casinoApiProviders).values({ key: QT, name: 'QTech' }).onConflictDoNothing()
  const [provider] = await tx.select().from(t.casinoApiProviders).where(eq(t.casinoApiProviders.key, QT))
  const tag = uid()
  const [vendor] = await tx.insert(t.casinoVendors).values({ name: 'QA QT Vendor ' + tag, slug: 'qa-qt-vendor-' + tag }).returning()
  const [game] = await tx.insert(t.casinoGames).values({
    apiProviderId: provider.id, vendorId: vendor.id, mainCategory: 'slots', externalId: 'QA-' + tag, name: 'QA QT Game ' + tag, slug: 'qa-qt-game-' + tag,
  }).returning()
  return { provider, vendor, game }
}

/** An open QTech bet as the player-site wallet leaves it: stake taken, no result. */
async function openBet(tx: any, tenant: string, player: any, g: any, roundId: string, over: Record<string, unknown> = {}) {
  const [bet] = await tx.insert(t.casinoBets).values({
    tenant, whitelabelId: tenant, userId: player.id, gameId: g.game.id, gameName: g.game.name, providerId: g.provider.id,
    vendorId: g.vendor.id, vendorName: g.vendor.name, stake: '100.00', status: 'active', gameRoundId: roundId,
    transactionId: 'qt-txn-' + uid(), currency: 'INR', walletType: 'cash', createdAt: hoursAgo(2), ...over,
  }).returning()
  return bet
}

const cashOf = async (tx: any, userId: number) => Number((await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0].cash)

test('settle books the payout on the bet, credits the cash once, and leaves ledger and audit rows', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const fx = await fixture(tx)
    const player = await fx.player()
    const g = await qtGame(tx)
    const roundId = 'qt-round-' + uid()
    const bet = await openBet(tx, fx.tenant, player, g, roundId)
    const before = await cashOf(tx, player.id)

    const view = await loadQtechGwRound(player.id, fx.tenant, roundId)
    assert.equal(view.block, null)
    assert.equal(view.openBets.length, 1)
    assert.equal(view.totalStake, 100)

    const result = await resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId, action: 'SETTLE', payout: 250, reason: 'QT shows payout 250', actorId: 'qa-super' })
    assert.equal(result.status, 'won')
    assert.equal(result.credited, 250)
    assert.equal(result.net, 150)

    const [row] = await tx.select().from(t.casinoBets).where(eq(t.casinoBets.id, bet.id))
    assert.equal(row.status, 'won')
    assert.equal(Number(row.payout), 250)
    assert.equal(Number(row.netAmount), 150)
    assert.equal(row.resultTransactionId, 'ADMINSETTLE-' + bet.id)
    assert.ok(row.settledAt)
    assert.equal((row.metadata as any).qtAdminResolution.action, 'SETTLE')
    assert.equal(await cashOf(tx, player.id), before + 250)

    const ledger = await tx.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.tenant, fx.tenant))
    assert.equal(ledger.filter((l: any) => l.type === 'credit' && (l.meta as any)?.adminSettle === true && Number(l.amount) === 250).length, 1)
    const wl = await tx.select().from(t.walletLedger).where(and(eqOp(t.walletLedger.userId, player.id), eqOp(t.walletLedger.category, 'casino_win')))
    assert.equal(wl.length, 1)
    const audit = await tx.select().from(t.auditLogs).where(and(eqOp(t.auditLogs.tenant, fx.tenant), eqOp(t.auditLogs.action, 'qtech_round_settle_manual')))
    assert.equal(audit.length, 1)

    const after = await loadQtechGwRound(player.id, fx.tenant, roundId)
    assert.equal(after.openBets.length, 0)
    assert.equal(after.adminResolution?.action, 'SETTLE')
    await assert.rejects(
      resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId, action: 'SETTLE', payout: 250, reason: 'again', actorId: 'qa-super' }),
      /no open bet/i,
    )
    assert.equal(await cashOf(tx, player.id), before + 250, 'a second settle pays nothing')
  })
})

test('settle pays only what QT did not already pay as interim deposits; payout 0 is a loss', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const fx = await fixture(tx)
    const player = await fx.player()
    const g = await qtGame(tx)
    const r1 = 'qt-round-' + uid()
    await openBet(tx, fx.tenant, player, g, r1, { metadata: { qtInterimPayout: 40 } })
    const before = await cashOf(tx, player.id)
    const settled = await resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId: r1, action: 'SETTLE', payout: 100, reason: 'QT total payout 100', actorId: 'qa-super' })
    assert.equal(settled.credited, 60)
    assert.equal(await cashOf(tx, player.id), before + 60)

    const r2 = 'qt-round-' + uid()
    const lostBet = await openBet(tx, fx.tenant, player, g, r2)
    const lost = await resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId: r2, action: 'SETTLE', payout: 0, reason: 'QT shows no win', actorId: 'qa-super' })
    assert.equal(lost.status, 'lost')
    assert.equal(lost.credited, 0)
    const [row] = await tx.select().from(t.casinoBets).where(eq(t.casinoBets.id, lostBet.id))
    assert.equal(Number(row.netAmount), -100)
    assert.equal(await cashOf(tx, player.id), before + 60)
  })
})

test('void refunds every open stake of the round and marks the bets', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const fx = await fixture(tx)
    const player = await fx.player()
    const g = await qtGame(tx)
    const roundId = 'qt-round-' + uid()
    const a = await openBet(tx, fx.tenant, player, g, roundId, { stake: '30.00' })
    const b = await openBet(tx, fx.tenant, player, g, roundId, { stake: '20.50' })
    const before = await cashOf(tx, player.id)

    const result = await resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId, action: 'VOID', reason: 'QT cancelled the round', actorId: 'qa-super' })
    assert.equal(result.status, 'void')
    assert.equal(result.credited, 50.5)
    assert.equal(await cashOf(tx, player.id), before + 50.5)
    for (const id of [a.id, b.id]) {
      const [row] = await tx.select().from(t.casinoBets).where(eq(t.casinoBets.id, id))
      assert.equal(row.status, 'void')
      assert.equal(row.rollbackTransactionId, 'ADMINVOID-' + id)
    }
    const refunds = await tx.select().from(t.walletLedger).where(and(eqOp(t.walletLedger.userId, player.id), eqOp(t.walletLedger.category, 'casino_rollback')))
    assert.equal(refunds.length, 2)
  })
})

test('refused: a young round, a bonus-wallet round, a void after an interim payout, and a round of another player', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const fx = await fixture(tx)
    const player = await fx.player()
    const other = await fx.player()
    const g = await qtGame(tx)
    const before = await cashOf(tx, player.id)

    const young = 'qt-round-' + uid()
    await openBet(tx, fx.tenant, player, g, young, { createdAt: new Date(Date.now() - 5 * 60_000) })
    await assert.rejects(resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId: young, action: 'VOID', reason: 'too soon', actorId: 'qa-super' }), /30 minutes/)

    const bonus = 'qt-round-' + uid()
    await openBet(tx, fx.tenant, player, g, bonus, { walletType: 'bonus' })
    await assert.rejects(resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId: bonus, action: 'SETTLE', payout: 10, reason: 'bonus round', actorId: 'qa-super' }), /bonus/i)

    const partPaid = 'qt-round-' + uid()
    await openBet(tx, fx.tenant, player, g, partPaid, { metadata: { qtInterimPayout: 5 } })
    await assert.rejects(resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId: partPaid, action: 'VOID', reason: 'void it', actorId: 'qa-super' }), /settle/i)

    const theirs = 'qt-round-' + uid()
    await openBet(tx, fx.tenant, other, g, theirs)
    await assert.rejects(resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId: theirs, action: 'VOID', reason: 'wrong player', actorId: 'qa-super' }), /no open bet/i)

    await assert.rejects(resolveQtechRound({ userId: player.id, tenant: fx.tenant, roundId: young, action: 'VOID', reason: ' ', actorId: 'qa-super' }), /reason/i)
    assert.equal(await cashOf(tx, player.id), before, 'nothing refused moved money')
  })
})
