/**
 * The admin player Transactions tab lists the "Bonus Win Forfeited" notes (owner 2026-12-12, shared
 * services/bonusLateWin.ts): a bonus-wallet win or refunded stake that went to no wallet because the card that funded
 * the bet expired or was forfeited, or a re-declared win the bet already held. The note is a ledger_entries row (type
 * 'void', amount 0, meta.type 'bonus_win_forfeited'); the tab shows it as bonus_win_forfeited with the forfeited
 * amount, the domain as the method and the bet as the reference. Bonus notes belong to the bonuses module: left out
 * while it is off (an off module's old data is hidden). Bets and other void rows are still not transactions.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts), inside a transaction that is
 * always rolled back.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/players/__tests__/playerTransactionsBonusForfeit.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { getPlayerTransactionsPage } = await import('../playerTransactionsPageRepo.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

async function world(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  const [wallet] = await tx.select().from(t.wallets).where(eq(t.wallets.userId, player.id))
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 12, 10, minute))
  // What bonusLateWin.recordForfeitedBonusMoney writes.
  await tx.insert(t.ledgerEntries).values({
    tenant: f.tenant, walletId: wallet.id, type: 'void', amount: '0', balanceBefore: '35.50', balanceAfter: '35.50', createdAt: at(1),
    meta: { type: 'bonus_win_forfeited', kind: 'win', reason: 'card_ended', betRef: 'matka:bet-1', bonusAwardId: 51, forfeitedAmount: '90.00', walletType: 'bonus', domain: 'matka', betId: 'bet-1' },
  })
  await tx.insert(t.ledgerEntries).values({
    tenant: f.tenant, walletId: wallet.id, type: 'void', amount: '0', balanceBefore: '35.50', balanceAfter: '35.50', createdAt: at(2),
    meta: { type: 'bonus_win_forfeited', kind: 'refund', reason: 'card_ended', betRef: 'casino:gap:7', bonusAwardId: null, forfeitedAmount: '25.00', walletType: 'bonus', domain: 'casino', provider: 'gapcasino' },
  })
  // A bet and a sports void settlement row: not transactions.
  await tx.insert(t.ledgerEntries).values({ tenant: f.tenant, walletId: wallet.id, type: 'debit', amount: '100', balanceBefore: '200', balanceAfter: '100', createdAt: at(3), meta: { type: 'casino_bet' } })
  await tx.insert(t.ledgerEntries).values({ tenant: f.tenant, walletId: wallet.id, type: 'void', amount: '0', balanceBefore: '100', balanceAfter: '100', createdAt: at(4), meta: { type: 'sports_settlement' } })
  routeDbToTransaction(mock, db, tx)
  return { f, player }
}

test('a forfeit note is listed as bonus_win_forfeited with the forfeited amount, the domain and the bet', async () => {
  await rollback(db, async (tx) => {
    const { f, player } = await world(tx)
    const page = await getPlayerTransactionsPage(f.tenant, player.id, { limit: 20 }, true)
    assert.equal(page.total, 2, JSON.stringify(page.items.map((r: any) => [r.type, r.amount])))
    const [refund, win] = page.items as any[]
    assert.deepEqual(
      [win.type, win.method, win.amount, win.netAmount, win.status, win.reference, win.balanceBefore, win.balanceAfter],
      ['bonus_win_forfeited', 'Matka', 90, 90, 'completed', 'matka:bet-1', 35.5, 35.5],
    )
    assert.deepEqual([refund.type, refund.method, refund.amount, refund.reference, refund.provider], ['bonus_win_forfeited', 'Casino', 25, 'casino:gap:7', 'gapcasino'])
    assert.equal(JSON.parse(win.metadata).reason, 'card_ended')
    mock.restoreAll()
  })
})

test('the Type filter finds them; with the bonuses module off they are left out', async () => {
  await rollback(db, async (tx) => {
    const { f, player } = await world(tx)
    assert.equal((await getPlayerTransactionsPage(f.tenant, player.id, { limit: 20, type: 'bonus_win_forfeited' }, true)).total, 2)
    assert.equal((await getPlayerTransactionsPage(f.tenant, player.id, { limit: 20, type: 'deposit' }, true)).total, 0)
    assert.equal((await getPlayerTransactionsPage(f.tenant, player.id, { limit: 20 }, true, true, false)).total, 0, 'a bonus note listed while bonuses are off')
    mock.restoreAll()
  })
})
