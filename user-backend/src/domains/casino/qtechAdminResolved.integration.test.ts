import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, eq as eqOp } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'

// Owner 2026-12-14: once a Super Admin settled or voided a QTech round by hand, money QT sends later
// for that round is acknowledged but NOT paid, and the admins get an alert. On the isolated QA
// database; every test is rolled back.
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const qt = await import('./qtechCasinoService.js')
test.before(() => guard(pool)); test.after(() => pool.end()); test.afterEach(() => mock.restoreAll())

async function setup(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  await tx.update(t.wallets).set({ cash: '10000' }).where(eq(t.wallets.userId, player.id))
  const [api] = await tx.insert(t.casinoApiProviders).values({ key: 'qtechcasino', name: 'Isolated QTech QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Isolated QTech QA' } }).returning()
  const code = 'QT-' + randomUUID(), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'QTech QA vendor', slug: code }).returning()
  await tx.insert(t.casinoGames).values({ apiProviderId: api.id, vendorId: vendor.id, mainCategory: 'casino', externalId: code, slug: code, name: 'QTech QA game' })
  const token = randomUUID()
  await tx.insert(t.userCasinoSessions).values({ tenant: f.tenant, userId: player.id, token, providerKey: 'qtechcasino', walletType: 'cash', expiresAt: new Date(Date.now() + 3600000) })
  routeDbToTransaction(mock, db, tx)
  const playerId = String(player.id)
  const cash = async () => Number((await tx.select().from(t.wallets).where(eq(t.wallets.userId, player.id)))[0].cash)
  const betOf = async (txnId: string) => (await tx.select().from(t.casinoBets).where(eq(t.casinoBets.userId, player.id))).find((b: any) => b.transactionId === txnId)
  const debit = (txnId: string, roundId: string, amount: number) =>
    qt.handleQtechDebit({ txnType: 'DEBIT', txnId, playerId, roundId, amount, currency: 'INR', gameId: code, completed: 'false' } as any, token)
  const credit = (txnId: string, roundId: string, amount: number) =>
    qt.handleQtechCredit({ txnType: 'CREDIT', txnId, playerId, roundId, amount, currency: 'INR', gameId: code, completed: 'true' } as any, token)
  const refund = (betId: string, txnId: string, roundId: string) =>
    qt.handleQtechRollback({ betId, txnId, playerId, roundId, amount: 0, currency: 'INR', gameId: code, completed: 'true' } as any, token)
  /** The alerts raised for this player; they are written just after the callback commits. */
  const alerts = async () => {
    for (let i = 0; i < 40; i++) {
      const rows = await tx.select().from(t.notifications).where(and(eqOp(t.notifications.tenant, f.tenant), eqOp(t.notifications.userId, player.id)))
      if (rows.length > 0 || i === 39) return rows
      await new Promise((r) => setTimeout(r, 25))
    }
    return []
  }
  return { ...f, player, cash, betOf, debit, credit, refund, alerts }
}

/** What the admin screen leaves on a bet it settled (admin-backend qtechResolveService). */
async function adminSettle(tx: any, betId: string, payout: number) {
  await tx.update(t.casinoBets).set({
    status: payout > 0 ? 'won' : 'lost', payout: String(payout), winAmount: String(payout), netAmount: String(payout - 100),
    resultTransactionId: 'ADMINSETTLE-' + betId, settledAt: new Date(),
    metadata: { qtAdminResolution: { action: 'SETTLE', payout, credit: payout, reason: 'QA', actorId: 'qa', at: new Date().toISOString() } },
  }).where(eq(t.casinoBets.id, betId))
}

test('a deposit on a round an admin settled is acknowledged, pays nothing, and raises one alert', async () => {
  await rollback(db, async (tx) => {
    const s = await setup(tx)
    assert.equal((await s.debit('d1', 'r1', 100)).statusCode, 201)
    const bet = await s.betOf('d1')
    await adminSettle(tx, bet.id, 0)
    const before = await s.cash()

    const late = await s.credit('c1', 'r1', 500)
    assert.equal(late.statusCode, 201, JSON.stringify(late))
    assert.equal(await s.cash(), before, 'the late deposit moved no money')
    const rows = await s.alerts()
    assert.equal(rows.length, 1)
    assert.equal((rows[0].metadata as any).alertKind, 'qtech_money_after_admin_resolve')
    assert.equal((rows[0].metadata as any).amount, 500)
    assert.equal((rows[0].metadata as any).roundId, 'r1')

    const replay = await s.credit('c1', 'r1', 500)
    assert.equal(replay.statusCode, 201)
    assert.equal(await s.cash(), before)
    assert.equal((await s.alerts()).length, 1, 'a replay raises no second alert')
  })
})

test('a deposit on a round an admin voided pays nothing and raises an alert', async () => {
  await rollback(db, async (tx) => {
    const s = await setup(tx)
    await s.debit('d1', 'r1', 100)
    const bet = await s.betOf('d1')
    await tx.update(t.casinoBets).set({ status: 'void', rollbackTransactionId: 'ADMINVOID-' + bet.id }).where(eq(t.casinoBets.id, bet.id))
    const before = await s.cash()
    assert.equal((await s.credit('c1', 'r1', 300)).statusCode, 201)
    assert.equal(await s.cash(), before)
    assert.equal((await s.alerts()).length, 1)
  })
})

test('a rollback of a bet an admin settled is acknowledged, refunds nothing, and raises an alert', async () => {
  await rollback(db, async (tx) => {
    const s = await setup(tx)
    await s.debit('d1', 'r1', 100)
    const bet = await s.betOf('d1')
    await adminSettle(tx, bet.id, 250)
    const before = await s.cash()
    assert.equal((await s.refund('d1', 'rb1', 'r1')).statusCode, 200)
    assert.equal(await s.cash(), before)
    assert.equal((await s.betOf('d1')).status, 'won')
    assert.equal((await s.alerts()).length, 1)
  })
})

test('a round QT itself settled still pays a further deposit as an additional win, with no alert', async () => {
  await rollback(db, async (tx) => {
    const s = await setup(tx)
    await s.debit('d1', 'r1', 100)
    await s.credit('c1', 'r1', 0)
    const before = await s.cash()
    assert.equal((await s.credit('c2', 'r1', 40)).statusCode, 201)
    assert.equal(await s.cash(), before + 40)
    assert.equal((await s.alerts()).length, 0)
  })
})
