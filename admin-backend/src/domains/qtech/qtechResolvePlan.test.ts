import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isAdminResolvedQtechBet,
  planQtechSettle,
  planQtechVoid,
  qtechResolveBlock,
  type OpenQtechBet,
} from './qtechResolvePlan.js'

const NOW = new Date('2026-12-14T12:00:00Z')
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000)

function bet(over: Partial<OpenQtechBet> = {}): OpenQtechBet {
  return {
    id: 'b1',
    stake: 100,
    interimPaid: 0,
    walletType: 'cash',
    createdAt: minutesAgo(90),
    ...over,
  }
}

test('settle: one bet won pays the whole payout and books stake + P/L', () => {
  const plan = planQtechSettle([bet()], 250)
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.equal(plan.status, 'won')
  assert.equal(plan.credit, 250)
  assert.equal(plan.totalStake, 100)
  assert.equal(plan.net, 150)
  assert.deepEqual(plan.parts, [{ betId: 'b1', payout: 250, net: 150 }])
})

test('settle: payout 0 is a loss and credits nothing', () => {
  const plan = planQtechSettle([bet()], 0)
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.equal(plan.status, 'lost')
  assert.equal(plan.credit, 0)
  assert.deepEqual(plan.parts, [{ betId: 'b1', payout: 0, net: -100 }])
})

test('settle: payout already banked as interim deposits is not paid twice', () => {
  // QT paid 40 on the open round before it stalled; the round's total payout is 100.
  const plan = planQtechSettle([bet({ interimPaid: 40 })], 100)
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.equal(plan.credit, 60)
  assert.equal(plan.interimPaid, 40)
  assert.deepEqual(plan.parts, [{ betId: 'b1', payout: 100, net: 0 }])
})

test('settle: a total payout below what was already paid is refused', () => {
  const plan = planQtechSettle([bet({ interimPaid: 40 })], 30)
  assert.equal(plan.ok, false)
  if (plan.ok) return
  assert.match(plan.reason, /already paid 40\.00/)
})

test('settle: several bets of one round split the payout to the paisa', () => {
  const plan = planQtechSettle([bet({ id: 'a', stake: 10 }), bet({ id: 'b', stake: 20 }), bet({ id: 'c', stake: 30 })], 100.01)
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.deepEqual(plan.parts, [
    { betId: 'a', payout: 33.34, net: 23.34 },
    { betId: 'b', payout: 33.34, net: 13.34 },
    { betId: 'c', payout: 33.33, net: 3.33 },
  ])
  assert.equal(plan.totalStake, 60)
  assert.equal(plan.credit, 100.01)
  assert.equal(plan.net, 40.01)
})

test('settle: a negative, missing or absurd payout is refused', () => {
  for (const payout of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const plan = planQtechSettle([bet()], payout)
    assert.equal(plan.ok, false, `payout ${payout}`)
  }
})

test('void: refunds every stake of the round', () => {
  const plan = planQtechVoid([bet({ id: 'a', stake: 10 }), bet({ id: 'b', stake: 25.5 })])
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.equal(plan.refund, 35.5)
  assert.deepEqual(plan.refunds, [{ betId: 'a', stake: 10 }, { betId: 'b', stake: 25.5 }])
})

test('void: a round QT already paid part of cannot be voided (settle it instead)', () => {
  const plan = planQtechVoid([bet({ interimPaid: 5 })])
  assert.equal(plan.ok, false)
  if (plan.ok) return
  assert.match(plan.reason, /settle/i)
})

test('block: no open bet, a round too young, and a non-cash wallet are refused', () => {
  assert.match(qtechResolveBlock([], NOW, 30) ?? '', /no open bet/i)
  assert.match(qtechResolveBlock([bet({ createdAt: minutesAgo(10) })], NOW, 30) ?? '', /30 minutes/)
  assert.match(qtechResolveBlock([bet({ walletType: 'bonus' })], NOW, 30) ?? '', /bonus/i)
  assert.match(qtechResolveBlock([bet({ walletType: 'referralBonus' })], NOW, 30) ?? '', /bonus/i)
  assert.equal(qtechResolveBlock([bet()], NOW, 30), null)
})

test('block: the age counts from the round\'s newest open bet', () => {
  const bets = [bet({ id: 'old', createdAt: minutesAgo(120) }), bet({ id: 'new', createdAt: minutesAgo(5) })]
  assert.match(qtechResolveBlock(bets, NOW, 30) ?? '', /30 minutes/)
})

test('admin-resolved: the markers of the admin screen and of the settle / void scripts', () => {
  assert.equal(isAdminResolvedQtechBet({ resultTransactionId: 'ADMINSETTLE-abc', rollbackTransactionId: null, metadata: null }), true)
  assert.equal(isAdminResolvedQtechBet({ resultTransactionId: null, rollbackTransactionId: 'ADMINVOID-abc', metadata: null }), true)
  assert.equal(isAdminResolvedQtechBet({ resultTransactionId: 'qt-txn-1', rollbackTransactionId: null, metadata: {} }), false)
  assert.equal(isAdminResolvedQtechBet({ resultTransactionId: null, rollbackTransactionId: null, metadata: null }), false)
})
