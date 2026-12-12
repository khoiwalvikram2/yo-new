/**
 * Player forfeit and bonus-code redeem hygiene (owner, 2026-12-12), against real Postgres, through the player resolvers.
 *
 * 1. forfeitBonus locks the player's wallet row first (the same order as activation, bonusActivationLock.ts) and
 *    cancels only an 'active' card, guarded in the UPDATE. No active card, or a card that finished meanwhile, gets a
 *    clear refusal and nothing changes. A main-wallet card still changes no wallet.
 * 2. redeemBonusCode counts a use of the code only when the award is made: the increment and the award run in one
 *    transaction, so a refused or failed award leaves the count as it was.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts). Every test but the races
 * runs inside a transaction that is always rolled back; a race needs real connections, so it commits its own
 * whitelabel and deletes everything it made at the end. The races run on a warm pool.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/bonusPlayerForfeitRedeem.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { inArray } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../db/client.js')
const { userAppMutationResolvers } = await import('../domains/userApp/resolvers/mutations.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const M = userAppMutationResolvers as any
const ctxFor = (userId: number, tenant: string) => ({ auth: { userId, tenant, requestTenant: tenant } }) as any
const NO_ACTIVE = 'You have no active bonus to forfeit'
const GENERIC = 'Could not claim this bonus. Please try again.'

async function card(tx: any, tenant: string, userId: number, o: { status?: string; amount?: string; wallet?: 'bonus' | 'main' | null } = {}) {
  const [campaign] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'forfeit hygiene', domain: 'casino', type: 'deposit', status: 'active', currency: 'INR',
    distributionType: 'roll_over', releaseType: 'bonus_amount_only', wageringWallet: o.wallet ?? 'bonus', rulesJson: {},
  }).returning()
  const [award] = await tx.insert(t.bonusAwards).values({
    userId, campaignId: campaign.id, domain: 'casino', type: 'deposit', status: o.status ?? 'active', amount: o.amount ?? '100',
    wageringReq: '1000', currentWagering: '0', distributionType: 'roll_over', releaseType: 'bonus_amount_only',
    wageringWallet: o.wallet === undefined ? null : o.wallet, triggerAmount: '1000',
  }).returning()
  return award
}
const awardRow = async (tx: any, id: number) => (await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, id)))[0]
const wallet = async (tx: any, userId: number) => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0]
const setBonus = (tx: any, userId: number, bonus: string) => tx.update(t.wallets).set({ bonus }).where(eq(t.wallets.userId, userId))
const forfeitRows = async (tx: any, walletId: number) =>
  (await tx.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.walletId, walletId))).filter((r: any) => r.meta?.type === 'bonus_forfeit')

// ---------------------------------------------------------------------------------------------------------------
// 1. forfeitBonus
test('forfeiting the active card cancels it and empties the bonus wallet, with one forfeit ledger row', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const active = await card(tx, f.tenant, player.id, { amount: '100' })
    await setBonus(tx, player.id, '100')
    routeDbToTransaction(mock, db, tx)
    const out = await M.forfeitBonus(null, {}, ctxFor(player.id, f.tenant))
    mock.restoreAll()
    assert.equal(out.meta.code, 200, out.meta.message)
    assert.equal((await awardRow(tx, active.id)).status, 'cancelled')
    const after = await wallet(tx, player.id)
    assert.equal(Number(after.bonus), 0)
    assert.equal((await forfeitRows(tx, after.id)).length, 1)
  })
})

test('with no active card, forfeit is refused clearly and changes nothing', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const pending = await card(tx, f.tenant, player.id, { status: 'pending' })
    const done = await card(tx, f.tenant, player.id, { status: 'completed' })
    await setBonus(tx, player.id, '40')
    routeDbToTransaction(mock, db, tx)
    const out = await M.forfeitBonus(null, {}, ctxFor(player.id, f.tenant))
    mock.restoreAll()
    assert.equal(out.meta.code, 400)
    assert.equal(out.meta.message, NO_ACTIVE)
    assert.deepEqual([(await awardRow(tx, pending.id)).status, (await awardRow(tx, done.id)).status], ['pending', 'completed'])
    const after = await wallet(tx, player.id)
    assert.equal(Number(after.bonus), 40, 'the bonus wallet is not touched')
    assert.equal((await forfeitRows(tx, after.id)).length, 0)
  })
})

test('forfeiting an active main-wallet card cancels it and changes no wallet', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const main = await card(tx, f.tenant, player.id, { amount: '80', wallet: 'main' })
    await setBonus(tx, player.id, '25')
    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    const out = await M.forfeitBonus(null, {}, ctxFor(player.id, f.tenant))
    mock.restoreAll()
    assert.equal(out.meta.code, 200, out.meta.message)
    assert.equal((await awardRow(tx, main.id)).status, 'cancelled')
    const after = await wallet(tx, player.id)
    assert.deepEqual([Number(after.cash), Number(after.bonus)], [Number(before.cash), 25])
    assert.equal((await forfeitRows(tx, after.id)).length, 0)
  })
})

// ---------------------------------------------------------------------------------------------------------------
/** Committed rows for a race: two connections cannot see a rolled-back transaction's rows. Cleans up after itself. */
async function race(run: (f: Awaited<ReturnType<typeof fixture>>, player: any) => Promise<void>) {
  const f = await fixture(db)
  let userId: number | null = null
  try {
    const player = await f.player('REGULAR')
    userId = player.id
    // Warm the pool, so both sides start on open connections (a cold pool staggers the race and it passes on luck).
    await Promise.all(Array.from({ length: 8 }, () => pool.query('SELECT pg_sleep(0.05)')))
    await run(f, player)
  } finally {
    if (userId != null) {
      const campaigns = (await db.select({ c: t.bonusAwards.campaignId }).from(t.bonusAwards).where(eq(t.bonusAwards.userId, userId))).map((r: any) => r.c)
      await db.delete(t.walletLedger).where(eq(t.walletLedger.userId, userId))
      await db.delete(t.ledgerEntries).where(eq(t.ledgerEntries.tenant, f.tenant))
      await db.delete(t.bonusAwards).where(eq(t.bonusAwards.userId, userId))
      if (campaigns.length) await db.delete(t.bonusCampaigns).where(inArray(t.bonusCampaigns.id, campaigns))
      await db.delete(t.wallets).where(eq(t.wallets.userId, userId))
      await db.delete(t.users).where(eq(t.users.id, userId))
    }
    await db.delete(t.bonusCampaigns).where(eq(t.bonusCampaigns.tenant, f.tenant))
    await db.delete(t.appConfigs).where(eq(t.appConfigs.whitelabelId, f.tenant))
    await db.delete(t.whitelabels).where(eq(t.whitelabels.id, f.tenant))
  }
}

test('two forfeits at the same time: one cancels the card, the other is refused; one forfeit ledger row', async () => {
  await race(async (f, player) => {
    const active = await card(db, f.tenant, player.id, { amount: '100' })
    await setBonus(db, player.id, '100')
    const outs = await Promise.all([M.forfeitBonus(null, {}, ctxFor(player.id, f.tenant)), M.forfeitBonus(null, {}, ctxFor(player.id, f.tenant))])
    const codes = outs.map((o: any) => o.meta.code).sort()
    assert.deepEqual(codes, [200, 400], `one forfeit, one refusal: ${JSON.stringify(outs.map((o: any) => o.meta))}`)
    assert.equal(outs.find((o: any) => o.meta.code === 400).meta.message, NO_ACTIVE)
    assert.equal((await awardRow(db, active.id)).status, 'cancelled')
    const after = await wallet(db, player.id)
    assert.equal(Number(after.bonus), 0)
    assert.equal((await forfeitRows(db, after.id)).length, 1, 'the bonus is forfeited once')
  })
})

/**
 * A second connection finishes the card while forfeit runs; it commits after a pause. `lockWallet` says whether the
 * finisher holds the wallet row too (the release paths do) or only the card row (the guarded UPDATE is what stops it).
 */
async function forfeitWhileFinishing(lockWallet: boolean) {
  let seen: { out: any; status: string; bonus: number; rows: number } | null = null
  await race(async (f, player) => {
    const active = await card(db, f.tenant, player.id, { amount: '100' })
    await setBonus(db, player.id, '100')
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      if (lockWallet) await client.query('SELECT id FROM wallets WHERE user_id = $1 FOR UPDATE', [player.id])
      await client.query("UPDATE bonus_awards SET status = 'completed', completed_at = now() WHERE id = $1", [active.id])
      const forfeit = M.forfeitBonus(null, {}, ctxFor(player.id, f.tenant))
      await new Promise((resolve) => setTimeout(resolve, 400))
      await client.query('COMMIT')
      const out = await forfeit
      const after = await wallet(db, player.id)
      seen = { out, status: (await awardRow(db, active.id)).status, bonus: Number(after.bonus), rows: (await forfeitRows(db, after.id)).length }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  })
  return seen!
}

test('a forfeit racing the card\'s completion (wallet held) is refused; the card stays completed and keeps its money', async () => {
  const seen = await forfeitWhileFinishing(true)
  assert.equal(seen.out.meta.code, 400, JSON.stringify(seen.out.meta))
  assert.equal(seen.out.meta.message, NO_ACTIVE)
  assert.deepEqual([seen.status, seen.bonus, seen.rows], ['completed', 100, 0])
})

test('a forfeit racing a completion that holds only the card row is stopped by the guarded update', async () => {
  const seen = await forfeitWhileFinishing(false)
  assert.equal(seen.out.meta.code, 400, JSON.stringify(seen.out.meta))
  assert.equal(seen.out.meta.message, 'This bonus can no longer be forfeited (it is completed)')
  assert.deepEqual([seen.status, seen.bonus, seen.rows], ['completed', 100, 0])
})

// ---------------------------------------------------------------------------------------------------------------
// 2. redeemBonusCode
async function codeFor(tx: any, tenant: string, over: Record<string, unknown> = {}) {
  const [campaign] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'redeem hygiene', domain: 'casino', type: 'direct_amount', status: 'active', currency: 'INR', codeMode: 'code',
    distributionType: 'roll_over', amountType: 'fixed', amount: '50', wagering: '2', rulesJson: {}, ...over,
  }).returning()
  const code = `QA${String(campaign.id)}${Date.now().toString(36)}`.toUpperCase()
  const [row] = await tx.insert(t.bonusCodes).values({ campaignId: campaign.id, code, status: 'active', maxUses: 5 }).returning()
  return { campaign, code, codeId: row.id }
}
const usedCount = async (tx: any, codeId: number) => Number((await tx.select().from(t.bonusCodes).where(eq(t.bonusCodes.id, codeId)))[0].usedCount ?? 0)

test('redeeming a code counts one use and makes the card', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const { campaign, code, codeId } = await codeFor(tx, f.tenant)
    routeDbToTransaction(mock, db, tx)
    const out = await M.redeemBonusCode(null, { code }, ctxFor(player.id, f.tenant))
    mock.restoreAll()
    assert.equal(out.meta.code, 200, out.meta.message)
    assert.equal(await usedCount(tx, codeId), 1)
    const cards = await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.campaignId, campaign.id))
    assert.equal(cards.length, 1)
  })
})

test('a code whose award is refused keeps its use count', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    // The campaign's one player place is taken: awardBonus answers 'Campaign player limit reached'.
    const { campaign, code, codeId } = await codeFor(tx, f.tenant, { numberOfPlayers: 1 })
    const other = await f.player('REGULAR')
    await tx.insert(t.bonusAwards).values({ userId: other.id, campaignId: campaign.id, domain: 'casino', type: 'direct_amount', status: 'pending', amount: '50' })
    routeDbToTransaction(mock, db, tx)
    const out = await M.redeemBonusCode(null, { code }, ctxFor(player.id, f.tenant))
    mock.restoreAll()
    assert.equal(out.meta.code, 400)
    assert.equal(out.meta.message, 'This bonus has reached its player limit')
    assert.equal(await usedCount(tx, codeId), 0, 'a refused award uses nothing')
  })
})

test('a code whose award fails in the database keeps its use count', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    // 2,000,000 x 100 wagering does not fit bonus_awards.wagering_req (numeric 10,2): the insert fails in Postgres.
    const { code, codeId } = await codeFor(tx, f.tenant, { amount: '2000000', wagering: '100' })
    routeDbToTransaction(mock, db, tx)
    const original = console.error
    console.error = () => {}
    let out: any
    try {
      out = await M.redeemBonusCode(null, { code }, ctxFor(player.id, f.tenant))
    } finally {
      console.error = original
    }
    mock.restoreAll()
    assert.equal(out.meta.message, GENERIC)
    assert.equal(await usedCount(tx, codeId), 0, 'the failed award took the use back with it')
  })
})

test('two redemptions of a code with one use left at the same time: exactly one succeeds, the count ends at the limit', async () => {
  // Committed rows: two connections cannot see a rolled-back transaction's rows. Two players, so the per-player limit
  // is not what stops the second one.
  const f = await fixture(db)
  const userIds: number[] = []
  let campaignId: number | null = null
  try {
    const one = await f.player('REGULAR')
    userIds.push(one.id)
    const two = await f.player('REGULAR')
    userIds.push(two.id)
    const { campaign, code, codeId } = await codeFor(db, f.tenant)
    campaignId = campaign.id
    await db.update(t.bonusCodes).set({ maxUses: 3, usedCount: 2 }).where(eq(t.bonusCodes.id, codeId))
    // Warm the pool, so both redemptions start on open connections (a cold pool staggers the race).
    await Promise.all(Array.from({ length: 8 }, () => pool.query('SELECT pg_sleep(0.05)')))
    const outs = await Promise.all([one, two].map((p) => M.redeemBonusCode(null, { code }, ctxFor(p.id, f.tenant))))
    const metas = outs.map((o: any) => o.meta)
    assert.deepEqual(metas.map((m: any) => m.code).sort(), [200, 400], `one redemption, one refusal: ${JSON.stringify(metas)}`)
    assert.equal(metas.find((m: any) => m.code === 400).message, 'Bonus code usage limit reached')
    assert.equal(await usedCount(db, codeId), 3, 'the count ends at the limit, never past it')
    const cards = await db.select().from(t.bonusAwards).where(eq(t.bonusAwards.campaignId, campaign.id))
    assert.equal(cards.length, 1, 'one card made')
  } finally {
    if (userIds.length) {
      await db.delete(t.walletLedger).where(inArray(t.walletLedger.userId, userIds))
      await db.delete(t.ledgerEntries).where(eq(t.ledgerEntries.tenant, f.tenant))
      await db.delete(t.bonusAwards).where(inArray(t.bonusAwards.userId, userIds))
    }
    if (campaignId != null) await db.delete(t.bonusCodes).where(eq(t.bonusCodes.campaignId, campaignId))
    await db.delete(t.bonusCampaigns).where(eq(t.bonusCampaigns.tenant, f.tenant))
    if (userIds.length) {
      await db.delete(t.wallets).where(inArray(t.wallets.userId, userIds))
      await db.delete(t.users).where(inArray(t.users.id, userIds))
    }
    await db.delete(t.appConfigs).where(eq(t.appConfigs.whitelabelId, f.tenant))
    await db.delete(t.whitelabels).where(eq(t.whitelabels.id, f.tenant))
  }
})
