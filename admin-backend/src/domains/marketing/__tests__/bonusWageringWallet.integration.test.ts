/**
 * Wagering Wallet for Roll Over bonuses (owner approved 2026-12-12), admin side, through the real resolvers on the
 * isolated QA database (tmp/domain-visibility-integration-fixtures.ts). Every test runs in a transaction that is
 * rolled back, audit rows included.
 *
 *   - create stores 'main' only for a roll_over deposit / daily_first_deposit campaign, 'bonus' when the field is
 *     absent, and refuses an explicit 'main' anywhere else with a clear message, storing nothing;
 *   - update keeps the stored value when the field is omitted, but an edit that leaves the campaign unable to have
 *     'main' (away from Roll Over, or to another type) stores 'bonus' even when the field is omitted, which is what
 *     the admin form sends for a campaign that is not Roll Over; an explicit 'main' it may not have is refused;
 *   - bonusCampaign, bonusCampaigns, PlayerBonus.campaign and bonusAwardsPage return it ('bonus' for a card made
 *     before the setting existed);
 *   - admin activate, forfeit, revoke and switch of a main-wallet card move no money (a switch away from a
 *     bonus-wallet card still forfeits that card's bonus wallet);
 *   - the main-wallet release counts as a bonus-to-cash transfer in the admin wallet reports.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/marketing/__tests__/bonusWageringWallet.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { and } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { marketingResolvers } = await import('../resolvers/index.js')
const { playersMutationResolvers } = await import('../../players/resolvers/mutations.js')
const { commonResolvers } = await import('../../common/resolvers/index.js')
const { getBonusToCashTransferStatsDb, listLedgerEntriesByWalletDb } = await import('../../../repos/players/walletsRepo.js')
const { getPlayerTransactionsPage } = await import('../../../repos/players/playerTransactionsPageRepo.js')
const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js')
const { updateBonusWagering } = await import('@shared/services/bonusService.js')
const { MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE } = await import('@shared/services/bonusWageringWallet.js')
test.before(() => guard(pool))
test.after(async () => { await closeRedisEmitter(); await pool.end() })
test.afterEach(() => mock.restoreAll())

const admin = (tenant: string) => ({ tenant, whitelabel: { id: tenant }, user: { sub: '1', roles: ['Whitelabel Admin'] }, permissions: [{ domain: 'all', actions: ['*'] }] })
const M = marketingResolvers.Mutation as any
const Q = marketingResolvers.Query as any
const players = playersMutationResolvers as any
/** The resolvers write some audit rows without awaiting them: let those land on the test transaction first. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

const base = { name: 'Wallet test', domain: 'global', status: 'draft', currency: 'INR', amountType: 'percentage', percentage: 10, wagering: 5 }
const storedWallet = async (tx: any, id: number | string) =>
  (await tx.select({ w: t.bonusCampaigns.wageringWallet, d: t.bonusCampaigns.distributionType, type: t.bonusCampaigns.type }).from(t.bonusCampaigns).where(eq(t.bonusCampaigns.id, Number(id))))[0]
const wallet = async (tx: any, userId: number) => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0]
const ledger = async (tx: any, walletId: number) => tx.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.walletId, walletId))
const walletLedger = async (tx: any, userId: number) => tx.select().from(t.walletLedger).where(eq(t.walletLedger.userId, userId))
const cardStatus = async (tx: any, id: number) => (await tx.select({ s: t.bonusAwards.status }).from(t.bonusAwards).where(eq(t.bonusAwards.id, id)))[0].s

async function campaign(tx: any, tenant: string, over: Record<string, unknown> = {}) {
  const [row] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'Deposit 10% main wallet', domain: 'global', type: 'deposit', status: 'active', currency: 'INR',
    distributionType: 'roll_over', releaseType: 'total_bonus_wallet', amountType: 'percentage', percentage: '10',
    wagering: '2', wageringWallet: 'main', rulesJson: {}, ...over,
  }).returning()
  return row
}
async function card(tx: any, campaignRow: any, userId: number, over: Record<string, unknown> = {}) {
  const [row] = await tx.insert(t.bonusAwards).values({
    campaignId: campaignRow.id, userId, domain: 'global', type: campaignRow.type, amount: '100', currency: 'INR',
    wageringReq: '2000', currentWagering: '0', status: 'pending', distributionType: 'roll_over',
    releaseType: campaignRow.releaseType, wageringWallet: campaignRow.wageringWallet, ...over,
  }).returning()
  return row
}

test("create stores 'main' only for a Roll Over deposit or daily first deposit, 'bonus' when absent, and refuses it elsewhere", async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const ctx = admin(f.tenant)
    const make = (input: Record<string, unknown>) => M.createBonusCampaignV2(undefined, { input: { ...base, ...input } }, ctx)
    routeDbToTransaction(mock, db, tx)

    const deposit = await make({ type: 'deposit', distributionType: 'roll_over', wageringWallet: 'main' })
    assert.equal(deposit.success, true, deposit.message)
    assert.equal(deposit.campaign.wageringWallet, 'main')
    const daily = await make({ type: 'daily_first_deposit', distributionType: 'roll_over', wageringWallet: 'main' })
    assert.equal(daily.campaign?.wageringWallet, 'main', daily.message)
    const absent = await make({ type: 'deposit', distributionType: 'roll_over' })
    assert.equal(absent.campaign?.wageringWallet, 'bonus', absent.message)
    const explicitBonus = await make({ type: 'deposit', distributionType: 'roll_over', wageringWallet: 'bonus' })
    assert.equal(explicitBonus.campaign?.wageringWallet, 'bonus', explicitBonus.message)

    for (const refused of [
      { type: 'deposit', distributionType: 'instant_cash' },
      { type: 'deposit', distributionType: 'instant_otp' },
      { type: 'deposit' },
      { type: 'daily_first_deposit', distributionType: 'instant_cash' },
      { type: 'signup', distributionType: 'roll_over' },
      { type: 'special', distributionType: 'roll_over' },
      { type: 'losing_bonus', distributionType: 'roll_over', releaseType: 'bonus_amount_only' },
    ]) {
      const res = await make({ ...refused, wageringWallet: 'main' })
      assert.deepEqual([res.success, res.message, res.campaign], [false, MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE, null], JSON.stringify(refused))
    }
    mock.restoreAll()

    const rows = await tx.select({ id: t.bonusCampaigns.id, w: t.bonusCampaigns.wageringWallet }).from(t.bonusCampaigns).where(eq(t.bonusCampaigns.tenant, f.tenant))
    assert.deepEqual(rows.map((r: any) => r.w).sort(), ['bonus', 'bonus', 'main', 'main'], 'a refused create stores nothing')
    assert.equal((await storedWallet(tx, deposit.campaign.id)).w, 'main')
  })
})

test("update: omitted keeps it; editing away from Roll Over (field omitted, as the admin form sends) stores 'bonus'; an explicit 'main' it may not have is refused", async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const ctx = admin(f.tenant)
    routeDbToTransaction(mock, db, tx)
    const created = await M.createBonusCampaignV2(undefined, { input: { ...base, type: 'deposit', distributionType: 'roll_over', wageringWallet: 'main' } }, ctx)
    const id = created.campaign.id
    const update = (input: Record<string, unknown>) => M.updateBonusCampaign(undefined, { input: { id, ...input } }, ctx)

    let res = await update({ name: 'Renamed' })
    assert.equal(res.campaign?.wageringWallet, 'main', res.message)
    assert.equal((await storedWallet(tx, id)).w, 'main', 'an edit that does not touch it keeps it')

    res = await update({ distributionType: 'instant_cash', wageringWallet: 'main' })
    assert.deepEqual([res.success, res.message], [false, MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE])
    assert.deepEqual(await storedWallet(tx, id), { w: 'main', d: 'roll_over', type: 'deposit' }, 'a refused update changes nothing')

    res = await update({ distributionType: 'instant_cash' })
    assert.equal(res.success, true, res.message)
    assert.equal(res.campaign.wageringWallet, 'bonus')
    assert.deepEqual(await storedWallet(tx, id), { w: 'bonus', d: 'instant_cash', type: 'deposit' }, 'edited away from Roll Over: stored bonus')

    res = await update({ distributionType: 'roll_over' })
    assert.equal(res.campaign?.wageringWallet, 'bonus', 'back to Roll Over without the field: the dropped choice does not come back')

    res = await update({ wageringWallet: 'main' })
    assert.equal(res.campaign?.wageringWallet, 'main', res.message)
    res = await update({ type: 'signup' })
    assert.equal(res.campaign?.wageringWallet, 'bonus', 'another type, field omitted: stored bonus')
    assert.equal((await storedWallet(tx, id)).w, 'bonus')

    res = await update({ type: 'daily_first_deposit', wageringWallet: 'main' })
    assert.equal(res.campaign?.wageringWallet, 'main', res.message)
    res = await update({ wageringWallet: 'bonus' })
    assert.equal(res.campaign?.wageringWallet, 'bonus')

    const other = await fixture(tx)
    const foreign = await M.updateBonusCampaign(undefined, { input: { id, wageringWallet: 'main' } }, admin(other.tenant))
    assert.deepEqual([foreign.success, foreign.message], [false, 'Campaign not found'])
    assert.equal((await storedWallet(tx, id)).w, 'bonus', "another tenant's update writes nothing")
  })
})

test("the reads return it: 'bonus' for an old campaign and for a card made before the setting", async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const ctx = admin(f.tenant)
    const player = await f.player('REGULAR')
    const main = await campaign(tx, f.tenant)
    const [old] = await tx.insert(t.bonusCampaigns).values({ tenant: f.tenant, name: 'Old roll over', domain: 'global', type: 'deposit', status: 'active', currency: 'INR', distributionType: 'roll_over' }).returning()
    const mainCard = await card(tx, main, player.id)
    const oldCard = await card(tx, old, player.id, { wageringWallet: null, amount: '20', wageringReq: '100' })
    routeDbToTransaction(mock, db, tx)

    assert.equal((await Q.bonusCampaign(undefined, { id: String(main.id) }, ctx)).wageringWallet, 'main')
    assert.equal((await Q.bonusCampaign(undefined, { id: String(old.id) }, ctx)).wageringWallet, 'bonus')
    const listed = await Q.bonusCampaigns(undefined, {}, ctx)
    assert.deepEqual(Object.fromEntries(listed.map((c: any) => [c.id, c.wageringWallet])), { [main.id]: 'main', [old.id]: 'bonus' })
    assert.equal((await (commonResolvers as any).PlayerBonus.campaign({ campaignId: main.id }, {}, ctx)).wageringWallet, 'main')

    const page = await Q.bonusAwardsPage(undefined, { filters: {}, offset: 0, limit: 50 }, ctx)
    const byId = Object.fromEntries(page.items.map((i: any) => [i.id, i.wageringWallet]))
    assert.deepEqual(byId, { [mainCard.id]: 'main', [oldCard.id]: 'bonus' })
  })
})

test('admin activate, forfeit, revoke and switch of a main-wallet card move no money', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const ctx = admin(f.tenant)
    const player = await f.player('REGULAR')
    await tx.update(t.wallets).set({ bonus: '500' }).where(eq(t.wallets.userId, player.id))
    const main = await campaign(tx, f.tenant)
    const bonusKind = await campaign(tx, f.tenant, { name: 'Deposit 10% bonus wallet', wageringWallet: 'bonus' })
    const start = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)

    const toActivate = await card(tx, main, player.id)
    const activated = await players.activateBonusAwardAdmin(undefined, { awardId: String(toActivate.id), remark: 'activate main' }, ctx)
    assert.equal(activated.success, true, activated.message)
    assert.equal(await cardStatus(tx, toActivate.id), 'active')
    const forfeited = await players.forfeitBonusAwardAdmin(undefined, { awardId: String(toActivate.id), remark: 'forfeit main' }, ctx)
    assert.equal(forfeited.success, true, forfeited.message)
    assert.equal(await cardStatus(tx, toActivate.id), 'cancelled')

    const toRevoke = await card(tx, main, player.id, { status: 'active', activatedAt: new Date() })
    const revoked = await players.revokePlayerBonus(undefined, { bonusId: String(toRevoke.id), reason: 'revoke main' }, ctx)
    assert.equal(revoked.success, true, revoked.message)
    assert.equal(await cardStatus(tx, toRevoke.id), 'cancelled')

    let now = await wallet(tx, player.id)
    assert.deepEqual([now.cash, now.bonus], [start.cash, start.bonus], 'activate, forfeit and revoke of a main card move nothing')
    assert.equal((await ledger(tx, start.id)).length, 0)
    assert.equal((await walletLedger(tx, player.id)).length, 0)

    // Switch from an active bonus-wallet card to a main card: the bonus card is forfeited as today, the main card credits nothing.
    const bonusCard = await card(tx, bonusKind, player.id, { status: 'active', activatedAt: new Date(), amount: '50', wageringReq: '100' })
    const mainNext = await card(tx, main, player.id)
    const switched = await players.switchBonusAwardAdmin(undefined, { awardId: String(mainNext.id), remark: 'switch to main' }, ctx)
    assert.equal(switched.success, true, switched.message)
    assert.equal(await cardStatus(tx, mainNext.id), 'active')
    assert.notEqual(await cardStatus(tx, bonusCard.id), 'active')
    now = await wallet(tx, player.id)
    assert.deepEqual([Number(now.cash), Number(now.bonus)], [Number(start.cash), 0], 'the bonus card is forfeited; the main card credits nothing')

    // Switch away from that main card to a bonus-wallet card: nothing is taken for the main card.
    await tx.update(t.wallets).set({ bonus: '30' }).where(eq(t.wallets.userId, player.id))
    const bonusNext = await card(tx, bonusKind, player.id, { amount: '40', wageringReq: '80' })
    const back = await players.switchBonusAwardAdmin(undefined, { awardId: String(bonusNext.id), remark: 'switch to bonus' }, ctx)
    assert.equal(back.success, true, back.message)
    assert.notEqual(await cardStatus(tx, mainNext.id), 'active')
    const debits = (await ledger(tx, start.id)).filter((l: any) => l.type === 'debit' && Number(l.meta?.bonusAwardId) === mainNext.id)
    assert.equal(debits.length, 0, 'switching away from a main card debits nothing for it')
    assert.equal(Number((await wallet(tx, player.id)).cash), Number(start.cash))
    await settle()
  })
})

test('the main-wallet release is a bonus-to-cash transfer in the admin wallet reports', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const main = await campaign(tx, f.tenant)
    const active = await card(tx, main, player.id, { status: 'active', activatedAt: new Date(Date.now() - 60_000) })
    await updateBonusWagering(player.id, f.tenant, 2000, 'casino', 'g1', 'cash', tx)
    assert.equal(await cardStatus(tx, active.id), 'completed')
    const w = await wallet(tx, player.id)
    const release = (await ledger(tx, w.id)).filter((l: any) => l.meta?.type === 'bonus_main_wallet_release')
    assert.equal(release.length, 1)
    routeDbToTransaction(mock, db, tx)

    assert.equal((await getBonusToCashTransferStatsDb({ tenant: f.tenant, walletId: w.id })).amount, 100)
    const transfers = await listLedgerEntriesByWalletDb({ tenant: f.tenant, walletId: w.id, type: 'transfer' })
    const transferIds = (Array.isArray(transfers) ? transfers : (transfers as any).items ?? (transfers as any).rows).map((r: any) => Number(r.id))
    assert.ok(transferIds.includes(Number(release[0].id)), 'listed under Transfer')
    const page = await getPlayerTransactionsPage(f.tenant, player.id, {}, false)
    const items = (page as any).items ?? []
    assert.ok(items.some((i: any) => i.id === `ledger_${release[0].id}` && i.type === 'transfer'), JSON.stringify(items))
  })
})
