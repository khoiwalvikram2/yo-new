/**
 * Wagering Wallet 'main' for Roll Over bonuses (owner approved 2026-12-12), against real Postgres.
 *
 * A roll_over deposit campaign with wagering_wallet 'main' awards a pending card needing deposit x wagering; activating
 * it credits nothing; only main (cash) wallet stakes placed after the activation count (a bonus-wallet stake does
 * not, a void Matka bet does not, a bet placed before the activation does not); on completion only the card's bonus
 * amount is paid into the main wallet, once (a later claim pays nothing more); a forfeit moves no money. Matka cash
 * bets count at settlement.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts), inside transactions that are
 * always rolled back.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/bonusMainWallet.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../db/client.js')
const { activateBonusAward, claimBonusAward, forfeitBonusAward, getBonusAwards } = await import('./userAppRepo.js')
const { awardDepositBonuses, updateBonusWagering } = await import('@shared/services/bonusService.js')
const { declareAndSettleMatka, voidAndRefundMatkaBet } = await import('@shared/matka/settlement.js')
const { placeMatkaEntries } = await import('../domains/matka/betService.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const awardRow = async (tx: any, id: number) => (await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, id)))[0]
const wallet = async (tx: any, userId: number) => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0]
const ledger = async (tx: any, walletId: number) => tx.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.walletId, walletId))
const walletLedger = async (tx: any, userId: number) => tx.select().from(t.walletLedger).where(eq(t.walletLedger.userId, userId))

async function campaign(tx: any, tenant: string, over: Record<string, unknown> = {}) {
  const [row] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'Deposit 10% main wallet', domain: 'global', type: 'deposit', status: 'active', currency: 'INR',
    distributionType: 'roll_over', releaseType: 'total_bonus_wallet', amountType: 'percentage', percentage: '10',
    wagering: '2', wageringWallet: 'main', rulesJson: {}, ...over,
  }).returning()
  return row
}

test('a main-wallet card: deposit x wagering, no credit on activation, cash stakes after activation only, paid once into cash', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const main = await campaign(tx, f.tenant)
    const bonusKind = await campaign(tx, f.tenant, { name: 'Deposit 10% bonus wallet', wageringWallet: 'bonus' })

    const awarded = await awardDepositBonuses({ tenant: f.tenant, userId: player.id, depositAmount: 1000, depositRef: 'dr:main-1', tx })
    assert.equal(awarded.awarded.length, 2, JSON.stringify(awarded))
    const cards = await Promise.all(awarded.awarded.map((id) => awardRow(tx, id)))
    const card = cards.find((c) => c.campaignId === main.id)!
    const sibling = cards.find((c) => c.campaignId === bonusKind.id)!
    assert.deepEqual([card.status, card.wageringWallet, Number(card.wageringReq), Number(card.amount)], ['pending', 'main', 2000, 100])
    assert.deepEqual([sibling.wageringWallet, Number(sibling.wageringReq)], ['bonus', 200], 'a bonus-wallet card keeps bonus x wagering')

    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    const listed = await activateBonusAward(card.id, player.id, f.tenant)
    mock.restoreAll()
    const active = await awardRow(tx, card.id)
    assert.equal(active.status, 'active')
    assert.ok(active.activatedAt instanceof Date)
    assert.equal((await awardRow(tx, sibling.id)).status, 'cancelled', 'one card per deposit still holds')
    const afterActivation = await wallet(tx, player.id)
    assert.deepEqual([afterActivation.cash, afterActivation.bonus], [before.cash, before.bonus], 'activation credits nothing')
    assert.equal((await ledger(tx, before.id)).length, 0)
    assert.equal((await walletLedger(tx, player.id)).length, 0)
    const item = (listed as any[]).find((c) => Number(c.id) === card.id)
    assert.deepEqual([item.wageringWallet, item.wageringAmount], ['main', 2000], 'bonusData shows the main wallet and deposit x wagering')

    const activatedAt: Date = active.activatedAt
    await updateBonusWagering(player.id, f.tenant, 500, 'casino', 'g1', 'bonus', tx)
    assert.equal(Number((await awardRow(tx, card.id)).currentWagering), 0, 'a bonus-wallet stake does not count')
    await updateBonusWagering(player.id, f.tenant, 500, 'sports', undefined, 'cash', tx, { placedAt: new Date(activatedAt.getTime() - 1000) })
    assert.equal(Number((await awardRow(tx, card.id)).currentWagering), 0, 'a bet placed before the activation does not count')
    await updateBonusWagering(player.id, f.tenant, 1500, 'casino', 'g1', 'cash', tx)
    assert.equal(Number((await awardRow(tx, card.id)).currentWagering), 1500)
    await updateBonusWagering(player.id, f.tenant, 600, 'sports', undefined, 'cash', tx, { placedAt: new Date(activatedAt.getTime() + 1000) })

    const done = await awardRow(tx, card.id)
    assert.equal(done.status, 'completed')
    assert.ok(done.completedAt instanceof Date)
    const paid = await wallet(tx, player.id)
    assert.equal(Number(paid.cash), Number(before.cash) + 100, 'only the bonus amount is paid into cash')
    assert.equal(Number(paid.bonus), Number(before.bonus), 'the bonus wallet is not touched')
    const releases = (await ledger(tx, before.id)).filter((r: any) => r.meta?.type === 'bonus_main_wallet_release')
    assert.equal(releases.length, 1)
    assert.deepEqual([releases[0].type, Number(releases[0].amount), releases[0].meta.bonusAwardId], ['credit', 100, card.id])
    const wl = await walletLedger(tx, player.id)
    assert.deepEqual(wl.map((r: any) => [r.walletType, r.category, r.direction, Number(r.amount), r.referenceId]), [['cash', 'bonus_transfer', 'credit', 100, String(card.id)]])

    routeDbToTransaction(mock, db, tx)
    await claimBonusAward(player.id, f.tenant)
    mock.restoreAll()
    assert.equal(Number((await wallet(tx, player.id)).cash), Number(paid.cash), 'a later claim pays nothing more')
    assert.equal((await ledger(tx, before.id)).filter((r: any) => r.meta?.type === 'bonus_main_wallet_release').length, 1)
    const whitelabel = (await tx.select().from(t.whitelabels).where(eq(t.whitelabels.id, f.tenant)))[0]
    assert.equal(Number(whitelabel.creditUsed ?? 0), 100, 'the whitelabel credit is deducted as for every bonus-to-cash release')
  })
})

test('forfeiting an active main-wallet card moves no money', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    await campaign(tx, f.tenant)
    const { awarded: [id] } = await awardDepositBonuses({ tenant: f.tenant, userId: player.id, depositAmount: 1000, depositRef: 'dr:main-2', tx })
    await tx.update(t.wallets).set({ bonus: '35' }).where(eq(t.wallets.userId, player.id))
    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    await activateBonusAward(id, player.id, f.tenant)
    await forfeitBonusAward(player.id, f.tenant)
    const listed = await getBonusAwards(player.id, f.tenant)
    mock.restoreAll()
    assert.equal((await awardRow(tx, id)).status, 'cancelled')
    const after = await wallet(tx, player.id)
    assert.deepEqual([after.cash, after.bonus], [before.cash, before.bonus], 'the bonus wallet is not zeroed for a main-wallet card')
    assert.equal((await ledger(tx, before.id)).length, 0)
    assert.equal((listed as any[]).find((c) => Number(c.id) === id).wageringWallet, 'main')
  })
})

test('Matka: cash stakes placed after the activation count at settlement; earlier and void bets do not; a bonus-wallet bet cannot use the card', async (tt) => {
  tt.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-25T04:00:00Z').getTime() })
  await rollback(db, async (tx) => {
    const tenant = 'matka-main-' + randomUUID().slice(0, 12)
    await tx.insert(t.whitelabels).values({ id: tenant, name: 'Isolated main wallet QA', domain: tenant + '.invalid', creditLimit: '10000', creditAvailable: '10000' })
    await tx.insert(t.appConfigs).values({ whitelabelId: tenant, matkaEnabled: true, maintenance: false, baseCurrency: 'INR', timeZone: 'UTC' })
    const [player] = await tx.insert(t.users).values({ tenant, name: 'Matka main wallet fixture', passwordHash: 'isolated-test-not-a-real-password', status: 'active', playerType: 'REGULAR', matkaVisible: true, matkaBetAllowed: true }).returning()
    await tx.insert(t.wallets).values({ tenant, userId: player.id, cash: '100000', bonus: '10000', currency: 'INR' })
    const [market] = await tx.insert(t.matkas).values({ tenant, name: 'Matka Main QA', code: 'qa-main', timezone: 'UTC', status: 'active', schedule: { openTime: '12:00', closeTime: '21:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] }, limits: { minBet: 10, maxBet: 10000 }, visibility: {}, settings: { matkaType: 'worli', betWindowMinsBeforeOpen: 15, betWindowMinsBeforeClose: 10 } }).returning()
    await tx.insert(t.matkaDefaultRates).values({ tenant, entries: { entries: Object.entries({ SINGLE: 9, JODI: 90, SINGLE_PANNA: 150, DOUBLE_PANNA: 300, TRIPLE_PANNA: 800, HALF_SANGAM: 1000, FULL_SANGAM: 10000, AB: 90, A: 9, B: 9 }).map(([betType, payoutMultiplier]) => ({ betType, payoutMultiplier })) } })
    const main = await campaign(tx, tenant, { domain: 'matka', rulesJson: { matkaGameIds: [market.id] } })
    const activatedAt = new Date('2026-10-25T04:00:00Z')
    const [card] = await tx.insert(t.bonusAwards).values({
      campaignId: main.id, userId: player.id, domain: 'matka', type: 'deposit', amount: '50', currency: 'INR', wageringReq: '100',
      currentWagering: '0', status: 'active', distributionType: 'roll_over', releaseType: 'total_bonus_wallet', wageringWallet: 'main',
      triggerAmount: '50', activatedAt,
    }).returning()
    const input = (entries: any[], walletType: 'CASH' | 'BONUS' = 'CASH') => ({ marketId: market.id, runDate: '2026-10-25', walletType, requestKey: randomUUID(), entries })
    const entry = (selection: string, amount: number) => ({ bidType: 'single', selection, amount, session: 'OPEN' })

    await assert.rejects(placeMatkaEntries(player.id, tenant, input([entry('3', 50)], 'BONUS'), tx), /No active bonus/, 'a main-wallet card funds no bonus-wallet bet')
    const placed = await placeMatkaEntries(player.id, tenant, input([entry('5', 100), entry('4', 200), entry('6', 30)]), tx)
    const bySelection = (n: string) => (placed.bets as any[]).find((b) => b.betNumbers === n)
    const [after, early, voided] = [bySelection('5'), bySelection('4'), bySelection('6')]
    await tx.update(t.matkaBets).set({ createdAt: new Date(activatedAt.getTime() + 60_000) }).where(eq(t.matkaBets.id, after.id))
    await tx.update(t.matkaBets).set({ createdAt: new Date(activatedAt.getTime() - 60_000) }).where(eq(t.matkaBets.id, early.id))
    await tx.update(t.matkaBets).set({ createdAt: new Date(activatedAt.getTime() + 60_000) }).where(eq(t.matkaBets.id, voided.id))
    const operator = { tenant, actorId: '123' }
    await voidAndRefundMatkaBet(tx, voided.id, 'Isolated main wallet audit', operator)
    const cashBefore = Number((await wallet(tx, player.id)).cash)

    const result = await declareAndSettleMatka(tx, { matkaId: market.id, date: '2026-10-25', type: 'open', result: '267' }, operator)
    assert.deepEqual(result.impact, { betsSettled: 2, winners: 1, totalPayout: 900 })
    const settledCard = await awardRow(tx, card.id)
    assert.equal(Number(settledCard.currentWagering), 100, 'only the 100 placed after the activation counts')
    assert.equal(settledCard.status, 'completed')
    assert.equal(Number((await wallet(tx, player.id)).cash), cashBefore + 900 + 50, 'the win and the bonus amount reach cash')
    const releases = (await tx.select().from(t.ledgerEntries).where(and(eq(t.ledgerEntries.tenant, tenant)))).filter((r: any) => r.meta?.type === 'bonus_main_wallet_release')
    assert.equal(releases.length, 1)
  })
})
