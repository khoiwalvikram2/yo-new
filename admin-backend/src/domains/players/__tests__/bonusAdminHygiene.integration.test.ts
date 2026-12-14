/**
 * Bonus admin hygiene (owner, 2026-12-12), through the real admin resolvers and repos on the isolated QA database
 * (tmp/domain-visibility-integration-fixtures.ts). Every test but the race runs in a transaction that is rolled back.
 *
 * 3. Admin activate / switch respect expiry: the player's overdue cards are expired first (as the player app does),
 *    and an expired card is refused with the player's own message, 'Bonus has expired' (code EXPIRED).
 * 4. Revoke / forfeit / set-status never overwrite a finished card: they act on pending / active cards only, and the
 *    change is guarded in the statement itself, so a card that finished meanwhile is left as it is.
 * 6. The bonus cards page's "total bonus paid" leaves out a main-wallet card that is still active: its money has not
 *    been paid yet (a completed main card counts).
 * 7. The admin PlayerBonus carries the card's own wagering wallet ('bonus' for a card made before the setting).
 * 1. An admin activation of a Wagering 0 Roll Over card releases it at once, as the player's does.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/players/__tests__/bonusAdminHygiene.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { inArray } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { playersMutationResolvers } = await import('../resolvers/mutations.js')
const { playersQueryResolvers } = await import('../resolvers/queries.js')
const { aggregateBonusAwardsAdminPageStats, forfeitBonusAwardByIdAdmin, updateBonusAwardStatus } = await import('../../../repos/marketing/bonusesRepo.js')
const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js')
test.before(() => guard(pool))
test.after(async () => { await closeRedisEmitter(); await pool.end() })
test.afterEach(() => mock.restoreAll())

const admin = (tenant: string) => ({ tenant, whitelabel: { id: tenant }, user: { sub: '1', roles: ['Whitelabel Admin'] }, permissions: [{ domain: 'all', actions: ['*'] }] })
const M = playersMutationResolvers as any
const Q = playersQueryResolvers as any
/** The resolvers write some audit rows without awaiting them: let those land on the test transaction first. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))
const DAY = 24 * 60 * 60 * 1000
const daysAgo = (n: number) => new Date(Date.now() - n * DAY)

type CardOpts = {
  status?: 'pending' | 'active' | 'completed' | 'cancelled' | 'expired'
  amount?: string
  wageringReq?: string
  awardedDaysAgo?: number
  expiryDays?: number | null
  wallet?: 'bonus' | 'main' | null
  campaignWallet?: 'bonus' | 'main'
}
async function card(tx: any, tenant: string, userId: number, o: CardOpts = {}) {
  const [campaign] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'admin hygiene', domain: 'casino', type: 'deposit', status: 'active', currency: 'INR', distributionType: 'roll_over',
    releaseType: 'bonus_amount_only', wageringWallet: o.campaignWallet ?? 'bonus', rulesJson: {},
    expiryBonusDays: o.expiryDays === undefined ? 3 : o.expiryDays,
  }).returning()
  const [award] = await tx.insert(t.bonusAwards).values({
    userId, campaignId: campaign.id, domain: 'casino', type: 'deposit', status: o.status ?? 'pending', amount: o.amount ?? '100',
    wageringReq: o.wageringReq ?? '500', currentWagering: '0', distributionType: 'roll_over', releaseType: 'bonus_amount_only',
    wageringWallet: o.wallet === undefined ? null : o.wallet, triggerAmount: '1000', awardedAt: daysAgo(o.awardedDaysAgo ?? 0),
    ...(o.status === 'active' ? { activatedAt: daysAgo(o.awardedDaysAgo ?? 0) } : {}),
  }).returning()
  return award
}
const awardRow = async (tx: any, id: number) => (await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, id)))[0]
const statusOf = async (tx: any, id: number) => (await awardRow(tx, id)).status
const wallet = async (tx: any, userId: number) => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0]
const setBonus = (tx: any, userId: number, bonus: string) => tx.update(t.wallets).set({ bonus }).where(eq(t.wallets.userId, userId))

// ---------------------------------------------------------------------------------------------------------------
// 3. Admin activate / switch respect expiry
test('admin activate of an overdue pending card: the card is expired and refused as the player is told', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const overdue = await card(tx, f.tenant, player.id, { awardedDaysAgo: 5 })
    routeDbToTransaction(mock, db, tx)
    const res = await M.activateBonusAwardAdmin(undefined, { awardId: String(overdue.id), remark: 'activate overdue' }, admin(f.tenant))
    mock.restoreAll()
    assert.deepEqual([res.success, res.code, res.message], [false, 'EXPIRED', 'Bonus has expired'])
    assert.equal(await statusOf(tx, overdue.id), 'expired', 'the expiry ran for the player first')
    assert.equal(Number((await wallet(tx, player.id)).bonus), 0, 'nothing credited')
    await settle()
  })
})

test('admin activate of a card already expired is refused with the same message', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const expired = await card(tx, f.tenant, player.id, { status: 'expired', awardedDaysAgo: 9 })
    routeDbToTransaction(mock, db, tx)
    const res = await M.activateBonusAwardAdmin(undefined, { awardId: String(expired.id), remark: 'activate expired' }, admin(f.tenant))
    const sw = await M.switchBonusAwardAdmin(undefined, { awardId: String(expired.id), remark: 'switch expired' }, admin(f.tenant))
    mock.restoreAll()
    assert.deepEqual([res.success, res.code, res.message], [false, 'EXPIRED', 'Bonus has expired'])
    assert.deepEqual([sw.success, sw.code, sw.message], [false, 'EXPIRED', 'Bonus has expired'])
    assert.equal(await statusOf(tx, expired.id), 'expired')
    await settle()
  })
})

test('an overdue active card is expired before an admin activation, which then goes ahead', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const old = await card(tx, f.tenant, player.id, { status: 'active', awardedDaysAgo: 5, amount: '300', wageringReq: '900' })
    await setBonus(tx, player.id, '300')
    const next = await card(tx, f.tenant, player.id, { amount: '100' })
    routeDbToTransaction(mock, db, tx)
    const res = await M.activateBonusAwardAdmin(undefined, { awardId: String(next.id), remark: 'activate next' }, admin(f.tenant))
    mock.restoreAll()
    assert.equal(res.success, true, `${res.code}: ${res.message}`)
    assert.deepEqual([await statusOf(tx, old.id), await statusOf(tx, next.id)], ['expired', 'active'])
    assert.equal(Number((await wallet(tx, player.id)).bonus), 100, 'the expired card\'s money is gone, the new card\'s credited')
    await settle()
  })
})

test('admin switch: an overdue target is expired and refused; an overdue active card leaves as an expiry, not a forfeit', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const old = await card(tx, f.tenant, player.id, { status: 'active', awardedDaysAgo: 5, amount: '300', wageringReq: '900' })
    await setBonus(tx, player.id, '300')
    const overdueTarget = await card(tx, f.tenant, player.id, { awardedDaysAgo: 6 })
    const next = await card(tx, f.tenant, player.id, { amount: '120' })
    routeDbToTransaction(mock, db, tx)
    const refused = await M.switchBonusAwardAdmin(undefined, { awardId: String(overdueTarget.id), remark: 'switch overdue' }, admin(f.tenant))
    const switched = await M.switchBonusAwardAdmin(undefined, { awardId: String(next.id), remark: 'switch next' }, admin(f.tenant))
    mock.restoreAll()
    assert.deepEqual([refused.success, refused.code, refused.message], [false, 'EXPIRED', 'Bonus has expired'])
    assert.equal(switched.success, true, `${switched.code}: ${switched.message}`)
    assert.deepEqual([await statusOf(tx, old.id), await statusOf(tx, overdueTarget.id), await statusOf(tx, next.id)], ['expired', 'expired', 'active'])
    const w = await wallet(tx, player.id)
    assert.equal(Number(w.bonus), 120)
    const types = (await tx.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.walletId, w.id))).map((r: any) => r.meta?.type)
    assert.ok(types.includes('bonus_expired') && !types.includes('bonus_switch_debit'), `the old card's money left as an expiry: ${types}`)
    await settle()
  })
})

test('an admin activation of a Wagering 0 Roll Over card releases it at once', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const zero = await card(tx, f.tenant, player.id, { amount: '100', wageringReq: '0', expiryDays: null })
    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    const res = await M.activateBonusAwardAdmin(undefined, { awardId: String(zero.id), remark: 'activate zero' }, admin(f.tenant))
    mock.restoreAll()
    assert.equal(res.success, true, `${res.code}: ${res.message}`)
    assert.equal(await statusOf(tx, zero.id), 'completed')
    const after = await wallet(tx, player.id)
    assert.deepEqual([Number(after.cash), Number(after.bonus)], [Number(before.cash) + 100, 0])
    await settle()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 4. Revoke / forfeit / set-status never overwrite a finished card
test('revoke leaves an expired, completed or cancelled card as it is, with a clear message', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    await setBonus(tx, player.id, '250')
    const finished = [
      await card(tx, f.tenant, player.id, { status: 'expired', expiryDays: null }),
      await card(tx, f.tenant, player.id, { status: 'completed', expiryDays: null }),
      await card(tx, f.tenant, player.id, { status: 'cancelled', expiryDays: null }),
    ]
    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    for (const c of finished) {
      await assert.rejects(
        M.revokePlayerBonus(undefined, { bonusId: String(c.id), reason: 'revoke finished' }, admin(f.tenant)),
        { message: `Only pending or active bonus cards can be revoked (this card is ${c.status})` },
      )
    }
    mock.restoreAll()
    assert.deepEqual(await Promise.all(finished.map((c) => statusOf(tx, c.id))), ['expired', 'completed', 'cancelled'])
    const after = await wallet(tx, player.id)
    assert.deepEqual([after.cash, after.bonus], [before.cash, before.bonus], 'no money moved')
  })
})

test('revoke still cancels a pending card, and an active card with its bonus money', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    await setBonus(tx, player.id, '100')
    const pending = await card(tx, f.tenant, player.id, { expiryDays: null })
    const active = await card(tx, f.tenant, player.id, { status: 'active', amount: '100', expiryDays: null })
    routeDbToTransaction(mock, db, tx)
    const r1 = await M.revokePlayerBonus(undefined, { bonusId: String(pending.id), reason: 'revoke pending' }, admin(f.tenant))
    const r2 = await M.revokePlayerBonus(undefined, { bonusId: String(active.id), reason: 'revoke active' }, admin(f.tenant))
    mock.restoreAll()
    assert.equal(r1.success && r2.success, true)
    assert.deepEqual([await statusOf(tx, pending.id), await statusOf(tx, active.id)], ['cancelled', 'cancelled'])
    assert.equal(Number((await wallet(tx, player.id)).bonus), 0)
    await settle()
  })
})

test('a status change guarded on the status it was read with leaves a card that changed meanwhile as it is', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const done = await card(tx, f.tenant, player.id, { status: 'completed', expiryDays: null })
    routeDbToTransaction(mock, db, tx)
    const changed = await updateBonusAwardStatus(done.id, 'cancelled', null, null, { fromStatuses: ['pending'] })
    mock.restoreAll()
    assert.equal(changed, false)
    assert.equal(await statusOf(tx, done.id), 'completed')
  })
})

test('an admin cancel stamps when the card was forfeited (completedAt), which the player\'s Bonus page shows', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const pending = await card(tx, f.tenant, player.id, { status: 'pending', expiryDays: null })
    const before = Date.now()
    routeDbToTransaction(mock, db, tx)
    const changed = await updateBonusAwardStatus(pending.id, 'cancelled', null, null, { fromStatuses: ['pending'] })
    mock.restoreAll()
    assert.equal(changed, true)
    const [row] = await tx.select({ status: t.bonusAwards.status, completedAt: t.bonusAwards.completedAt }).from(t.bonusAwards).where(eq(t.bonusAwards.id, pending.id))
    assert.equal(row.status, 'cancelled')
    assert.ok(row.completedAt instanceof Date && row.completedAt.getTime() >= before - 60_000, `completedAt is stamped (got ${row.completedAt})`)
  })
})

test('setBonusAwardStatus and forfeit refuse a finished card and leave it as it is', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const done = await card(tx, f.tenant, player.id, { status: 'completed', expiryDays: null })
    routeDbToTransaction(mock, db, tx)
    await assert.rejects(
      M.setBonusAwardStatus(undefined, { awardId: String(done.id), status: 'cancelled', remark: 'cancel completed' }, admin(f.tenant)),
      /Only pending bonus cards can be updated here \(current status: completed\)/,
    )
    const forfeit = await M.forfeitBonusAwardAdmin(undefined, { awardId: String(done.id), remark: 'forfeit completed' }, admin(f.tenant))
    mock.restoreAll()
    assert.equal(forfeit.success, false)
    assert.match(forfeit.message, /Only active bonus cards can be forfeited/)
    assert.equal(await statusOf(tx, done.id), 'completed')
  })
})

test('a forfeit racing a completion leaves the completed card and its wallet as they are', async () => {
  // Committed rows: the completion holds the wallet row on its own connection while the forfeit starts.
  const f = await fixture(db)
  let userId: number | null = null
  const campaigns: number[] = []
  try {
    const player = await f.player('REGULAR')
    userId = player.id
    const active = await card(db, f.tenant, player.id, { status: 'active', amount: '100', expiryDays: null })
    campaigns.push(active.campaignId)
    await setBonus(db, player.id, '100')
    await Promise.all(Array.from({ length: 6 }, () => pool.query('SELECT pg_sleep(0.05)')))

    // The completion (a bet settling the last wagering, as the bet paths do): wallet locked, card completed, held.
    const holder = await pool.connect()
    let forfeit: Promise<{ ok: boolean; reason?: string }> | null = null
    try {
      await holder.query('BEGIN')
      await holder.query('SELECT id FROM wallets WHERE user_id = $1 ORDER BY id LIMIT 1 FOR UPDATE', [player.id])
      await holder.query(`UPDATE bonus_awards SET status = 'completed', completed_at = now() WHERE id = $1`, [active.id])
      // The forfeit reads the card as still active (the completion is not committed) and must then wait for it.
      forfeit = forfeitBonusAwardByIdAdmin({ awardId: active.id, tenant: f.tenant }) as any
      await new Promise((resolve) => setTimeout(resolve, 400))
      await holder.query('COMMIT')
    } finally {
      holder.release()
    }
    const result = await forfeit!
    assert.equal(result.ok, false, 'the forfeit is refused once it sees the card completed')
    assert.equal(await statusOf(db, active.id), 'completed', 'the completed card is not overwritten as cancelled')
    assert.equal(Number((await wallet(db, player.id)).bonus), 100, 'the bonus wallet is not zeroed by a refused forfeit')
  } finally {
    if (userId != null) {
      await db.delete(t.walletLedger).where(eq(t.walletLedger.userId, userId))
      await db.delete(t.ledgerEntries).where(eq(t.ledgerEntries.tenant, f.tenant))
      await db.delete(t.bonusAwards).where(eq(t.bonusAwards.userId, userId))
      await db.delete(t.wallets).where(eq(t.wallets.userId, userId))
      await db.delete(t.users).where(eq(t.users.id, userId))
    }
    if (campaigns.length) await db.delete(t.bonusCampaigns).where(inArray(t.bonusCampaigns.id, campaigns))
    await db.delete(t.appConfigs).where(eq(t.appConfigs.whitelabelId, f.tenant))
    await db.delete(t.whitelabels).where(eq(t.whitelabels.id, f.tenant))
  }
})

// ---------------------------------------------------------------------------------------------------------------
// 6. Total bonus paid
test('total bonus paid counts active bonus-wallet cards and completed cards, not an active main-wallet card', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const opts = { expiryDays: null }
    await card(tx, f.tenant, player.id, { ...opts, status: 'active', amount: '100', wallet: 'bonus' })
    await card(tx, f.tenant, player.id, { ...opts, status: 'active', amount: '200', wallet: 'main' })
    await card(tx, f.tenant, player.id, { ...opts, status: 'completed', amount: '300', wallet: 'main' })
    await card(tx, f.tenant, player.id, { ...opts, status: 'completed', amount: '400', wallet: null })
    await card(tx, f.tenant, player.id, { ...opts, status: 'active', amount: '50', wallet: null })
    await card(tx, f.tenant, player.id, { ...opts, status: 'pending', amount: '500' })
    routeDbToTransaction(mock, db, tx)
    const stats = await aggregateBonusAwardsAdminPageStats(f.tenant, {}, undefined)
    mock.restoreAll()
    assert.equal(Number(stats.totalBonusPaid), 850, '100 + 50 (active bonus wallet) + 300 + 400 (completed); not the 200 active main, not the pending 500')
  })
})

// ---------------------------------------------------------------------------------------------------------------
// 7. The card's own wagering wallet
test('playerBonuses returns each card\'s own wagering wallet, bonus for a card made before the setting', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const legacy = await card(tx, f.tenant, player.id, { wallet: null, campaignWallet: 'main', expiryDays: null })
    const main = await card(tx, f.tenant, player.id, { wallet: 'main', campaignWallet: 'bonus', expiryDays: null })
    routeDbToTransaction(mock, db, tx)
    const rows = await Q.playerBonuses(undefined, { playerId: String(player.id) }, admin(f.tenant))
    mock.restoreAll()
    const byId = Object.fromEntries(rows.map((r: any) => [Number(r.id), r.wageringWallet]))
    assert.deepEqual(byId, { [legacy.id]: 'bonus', [main.id]: 'main' }, 'the card\'s value, not its campaign\'s')
  })
})
