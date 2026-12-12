/**
 * Bonus wagering accounting (owner approved 2026-12-12), against real Postgres.
 *
 *  1. A bet counts toward a card once (bonus_wagering_contributions, unique per card and bet_ref): a re-settled result
 *     or a repeated callback counts nothing more.
 *  2. A rollback / re-declare takes the stake back off a card that is still active (the row is marked reversed, so the
 *     re-declared result counts it once again); a card that completed keeps its wagering and its payment, and the
 *     correction is never blocked.
 *  3. Concurrent stakes of one player all land (atomic increment) and complete a card once.
 *  5. A bonus-wallet bet that settles after the card that funded it was expired or forfeited (cancelled) pays into no
 *     wallet; a ledger note records it. A card that completed, or no identifiable card, is credited as before. A
 *     rollback of a win whose card has ended (completed included) takes nothing back, and the same bet's re-declared
 *     win is then not paid twice.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts). Every test runs inside a
 * transaction that is rolled back, except the concurrency test, which needs separate connections: it commits its rows
 * under a fresh QA tenant and deletes them afterwards.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/bonusWageringContributions.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, sql } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../db/client.js')
const { updateBonusWagering } = await import('@shared/services/bonusService.js')
const { updateMatkaBonusWagering } = await import('@shared/matka/bonus.js')
const { declareAndSettleMatka, reverseMatkaResult, voidAndRefundMatkaBet } = await import('@shared/matka/settlement.js')
const { placeMatkaEntries } = await import('../domains/matka/betService.js')
const { bonusWageringContributions } = await import('@shared/db/schema.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const CLOCK = new Date('2026-10-25T04:00:00Z')
const freeze = (tc: any) => tc.mock.timers.enable({ apis: ['Date'], now: CLOCK.getTime() })
const card = async (tx: any, id: number) => (await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, id)))[0]
const contributions = async (tx: any, awardId: number) =>
  tx.select().from(bonusWageringContributions).where(eq(bonusWageringContributions.awardId, awardId))
const walletOf = async (tx: any, userId: number) => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0]
const forfeitNotes = async (tx: any, walletId: number) =>
  (await tx.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.walletId, walletId))).filter((r: any) => r.meta?.type === 'bonus_win_forfeited')

async function bonusCard(tx: any, tenant: string, userId: number, over: { domain?: string; wageringReq?: string; wageringWallet?: 'main' | 'bonus' } = {}) {
  const domain = over.domain ?? 'matka'
  const [campaign] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'Wagering QA', domain, type: 'direct_amount', status: 'active', currency: 'INR', distributionType: 'roll_over',
    wageringWallet: over.wageringWallet ?? 'bonus', rulesJson: {},
  }).returning()
  const [award] = await tx.insert(t.bonusAwards).values({
    userId, campaignId: campaign.id, domain, type: 'direct_amount', status: 'active', amount: '100', wageringReq: over.wageringReq ?? '100000',
    currentWagering: '0', distributionType: 'roll_over', wageringWallet: over.wageringWallet ?? 'bonus', activatedAt: new Date('2026-10-24T00:00:00Z'),
  }).returning()
  return award
}

/** A Worli market open on CLOCK's day, with the default rates (single pays 9x). */
async function matkaMarket(tx: any, tenant: string) {
  await tx.update(t.appConfigs).set({ timeZone: 'UTC' }).where(eq(t.appConfigs.whitelabelId, tenant))
  const [market] = await tx.insert(t.matkas).values({
    tenant, name: 'Wagering QA Market', code: 'qa-' + randomUUID().slice(0, 8), timezone: 'UTC', status: 'active',
    schedule: { openTime: '12:00', closeTime: '21:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] }, limits: { minBet: 10, maxBet: 10000 }, visibility: {},
    settings: { matkaType: 'worli', betWindowMinsBeforeOpen: 15, betWindowMinsBeforeClose: 10 },
  }).returning()
  await tx.insert(t.matkaDefaultRates).values({ tenant, entries: { entries: [{ betType: 'SINGLE', payoutMultiplier: 9 }] } })
  return market
}

async function matkaWorld(tx: any) {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  await tx.update(t.wallets).set({ cash: '100000', bonus: '10000' }).where(eq(t.wallets.userId, player.id))
  const market = await matkaMarket(tx, f.tenant)
  const operator = { tenant: f.tenant, actorId: '123' }
  /** Stake `amount` on single 5 (Open '267' wins it). */
  const place = async (walletType: 'CASH' | 'BONUS', amount: number) => {
    await placeMatkaEntries(player.id, f.tenant, { marketId: market.id, runDate: '2026-10-25', walletType, requestKey: randomUUID(), entries: [{ bidType: 'single', selection: '5', amount, session: 'OPEN' }] } as any, tx)
    const [bet] = await tx.select().from(t.matkaBets).where(eq(t.matkaBets.userId, player.id)).orderBy(sql`${t.matkaBets.createdAt} desc`).limit(1)
    return bet
  }
  const declare = (result = '267') => declareAndSettleMatka(tx, { matkaId: market.id, date: '2026-10-25', type: 'open', result }, operator)
  const reverse = (id: string) => reverseMatkaResult(tx, { id, reason: 'QA' }, operator)
  const bet = async (id: string) => (await tx.select().from(t.matkaBets).where(eq(t.matkaBets.id, id)))[0]
  return { f, player, market, operator, place, declare, reverse, bet }
}

test('Matka bonus bet: counted once, taken back by the rollback while the card is active, counted again on re-declare', async (tc) => {
  freeze(tc)
  await rollback(db, async (tx) => {
    const w = await matkaWorld(tx)
    const award = await bonusCard(tx, w.f.tenant, w.player.id)
    const bet = await w.place('BONUS', 100)
    assert.equal(bet.bonusAwardId, award.id)

    const r1 = await w.declare()
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100)
    assert.deepEqual((await contributions(tx, award.id)).map((r: any) => [r.betRef, r.amount, r.reversedAt]), [[`matka:${bet.id}`, '100.00', null]])

    // The same bet's wagering again (a re-run settlement step): nothing more.
    await updateMatkaBonusWagering(tx, { tenant: w.f.tenant, userId: w.player.id, awardId: award.id, stake: 10000n, betRef: `matka:${bet.id}` })
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100, 'a bet counted twice')

    await w.reverse(r1.id)
    assert.equal(Number((await card(tx, award.id)).currentWagering), 0)
    assert.ok((await contributions(tx, award.id))[0].reversedAt, 'the contribution was not marked reversed')

    await w.declare('268')
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100)
    assert.equal((await contributions(tx, award.id))[0].reversedAt, null)
  })
})

test('Matka cash bet on a main-wallet card: counted once, taken back by the rollback, counted again on re-declare', async (tc) => {
  freeze(tc)
  await rollback(db, async (tx) => {
    const w = await matkaWorld(tx)
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'global', wageringWallet: 'main' })
    const bet = await w.place('CASH', 100)
    const r1 = await w.declare()
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100)
    await updateBonusWagering(w.player.id, w.f.tenant, 100, 'matka', w.market.id, 'cash', tx, { betRef: `matka:${bet.id}` })
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100, 'a bet counted twice')
    await w.reverse(r1.id)
    assert.equal(Number((await card(tx, award.id)).currentWagering), 0, 'the rolled-back cash bet still counts')
    await w.declare('268')
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100)
  })
})

test('Matka: a card the bet completed keeps its wagering and payment; the rollback goes through; the re-declared win is not paid twice', async (tc) => {
  freeze(tc)
  await rollback(db, async (tx) => {
    const w = await matkaWorld(tx)
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { wageringReq: '10' })
    const bet = await w.place('BONUS', 10)
    const r1 = await w.declare()
    const completed = await card(tx, award.id)
    assert.deepEqual([completed.status, Number(completed.currentWagering)], ['completed', 10])
    const paid = await walletOf(tx, w.player.id)
    // Released (bonus_amount_only): the card's 100 into cash, the bonus wallet emptied.
    assert.deepEqual([Number(paid.cash), Number(paid.bonus)], [100000 + 100, 0])

    await w.reverse(r1.id)
    const kept = await card(tx, award.id)
    assert.deepEqual([kept.status, Number(kept.currentWagering)], ['completed', 10])
    const after = await walletOf(tx, w.player.id)
    assert.deepEqual([Number(after.cash), Number(after.bonus)], [Number(paid.cash), 0], 'nothing was clawed back')
    assert.equal((await w.bet(bet.id)).status, 'active')

    // Re-declared: the bet still holds the win the rollback did not take back, so it is not paid twice (a note says
    // so), and the completed card counts nothing more.
    await w.declare()
    const again = await walletOf(tx, w.player.id)
    assert.deepEqual([Number(again.cash), Number(again.bonus)], [Number(paid.cash), 0])
    assert.equal(Number((await card(tx, award.id)).currentWagering), 10)
    assert.equal((await w.bet(bet.id)).actualWin, '0.00')
    const notes = await forfeitNotes(tx, paid.id)
    assert.deepEqual(notes.map((n: any) => [n.meta.kind, n.meta.reason, n.meta.forfeitedAmount, n.meta.betRef]), [['win', 'already_paid', '90.00', `matka:${bet.id}`]])
  })
})

test('Matka: a bonus bet whose card completed before the result is credited as before; its rollback takes nothing and the re-declared win is not paid twice', async (tc) => {
  freeze(tc)
  await rollback(db, async (tx) => {
    const w = await matkaWorld(tx)
    const award = await bonusCard(tx, w.f.tenant, w.player.id)
    const bet = await w.place('BONUS', 10)
    // Another bet finished the card's wagering before this one settled.
    await tx.update(t.bonusAwards).set({ status: 'completed', completedAt: new Date() }).where(eq(t.bonusAwards.id, award.id))
    const before = await walletOf(tx, w.player.id)

    const r1 = await w.declare()
    const paid = await walletOf(tx, w.player.id)
    assert.equal(Number(paid.bonus), Number(before.bonus) + 90, 'a first settlement after the card completed was not credited as before')
    assert.equal((await w.bet(bet.id)).actualWin, '90.00')
    assert.equal((await forfeitNotes(tx, before.id)).length, 0)

    // The card has ended: the rollback takes nothing back (and is not blocked).
    await w.reverse(r1.id)
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), Number(paid.bonus), 'the rollback clawed back a win of a completed card')
    assert.equal((await w.bet(bet.id)).status, 'active')

    // Re-declared: the same bet's win was paid once and kept, so it is not paid again.
    await w.declare()
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), Number(paid.bonus), 'the re-declared win was paid twice')
    assert.equal((await w.bet(bet.id)).actualWin, '0.00')
    const notes = await forfeitNotes(tx, before.id)
    assert.deepEqual(notes.map((n: any) => [n.meta.kind, n.meta.reason, n.meta.forfeitedAmount]), [['win', 'already_paid', '90.00']])
  })
})

test('Matka: a bonus bet with no identifiable card (its card row is gone, or the bet names none) is credited as before', async (tc) => {
  freeze(tc)
  await rollback(db, async (tx) => {
    const w = await matkaWorld(tx)
    const award = await bonusCard(tx, w.f.tenant, w.player.id)
    const gone = await w.place('BONUS', 10)
    const unnamed = await w.place('BONUS', 10)
    // A legacy bet that names no card; the player's card has since expired.
    await tx.update(t.matkaBets).set({ bonusAwardId: null }).where(eq(t.matkaBets.id, unnamed.id))
    // The other bet's card row no longer exists.
    const other = await bonusCard(tx, w.f.tenant, w.player.id)
    await tx.update(t.matkaBets).set({ bonusAwardId: other.id }).where(eq(t.matkaBets.id, gone.id))
    await tx.delete(t.bonusAwards).where(eq(t.bonusAwards.id, other.id))
    await tx.update(t.bonusAwards).set({ status: 'expired', completedAt: new Date() }).where(eq(t.bonusAwards.id, award.id))
    const before = await walletOf(tx, w.player.id)

    await w.declare()
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), Number(before.bonus) + 180, 'a bet with no identifiable card was not credited as before')
    assert.deepEqual([(await w.bet(gone.id)).actualWin, (await w.bet(unnamed.id)).actualWin], ['90.00', '90.00'])
    assert.equal((await forfeitNotes(tx, before.id)).length, 0)
  })
})

test('Matka: a bonus bet whose card expired before the result wins into no wallet, with a ledger note; its rollback takes nothing', async (tc) => {
  freeze(tc)
  await rollback(db, async (tx) => {
    const w = await matkaWorld(tx)
    const award = await bonusCard(tx, w.f.tenant, w.player.id)
    const bet = await w.place('BONUS', 10)
    // The expiry job: the card closes and the bonus wallet is emptied.
    await tx.update(t.bonusAwards).set({ status: 'expired' }).where(eq(t.bonusAwards.id, award.id))
    await tx.update(t.wallets).set({ bonus: '0' }).where(eq(t.wallets.userId, w.player.id))
    const wallet = await walletOf(tx, w.player.id)

    const r1 = await w.declare()
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 0, 'the late win was paid into the bonus wallet')
    const settled = await w.bet(bet.id)
    assert.deepEqual([settled.status, settled.actualWin], ['won', '0.00'])
    const [note, ...more] = await forfeitNotes(tx, wallet.id)
    assert.equal(more.length, 0)
    assert.deepEqual([note.type, note.amount, note.balanceBefore, note.balanceAfter], ['void', '0.00', '0.00', '0.00'])
    assert.deepEqual([note.meta.kind, note.meta.reason, note.meta.betRef, note.meta.bonusAwardId, note.meta.forfeitedAmount, note.meta.walletType], ['win', 'card_ended', `matka:${bet.id}`, award.id, '90.00', 'bonus'])
    const moved = await tx.select().from(t.walletLedger).where(and(eq(t.walletLedger.userId, w.player.id), eq(t.walletLedger.referenceId, bet.id), eq(t.walletLedger.category, 'matka_win')))
    assert.equal(moved.length, 0, 'a forfeited win wrote a wallet movement')
    assert.equal(Number((await card(tx, award.id)).currentWagering), 0, 'a closed card earned wagering')

    await w.reverse(r1.id)
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 0)
    assert.equal((await w.bet(bet.id)).status, 'active')
  })
})

test('Matka: voiding a bonus bet whose card was forfeited refunds nothing, with a ledger note', async (tc) => {
  freeze(tc)
  await rollback(db, async (tx) => {
    const w = await matkaWorld(tx)
    const award = await bonusCard(tx, w.f.tenant, w.player.id)
    const bet = await w.place('BONUS', 10)
    await tx.update(t.bonusAwards).set({ status: 'cancelled' }).where(eq(t.bonusAwards.id, award.id))
    await tx.update(t.wallets).set({ bonus: '0' }).where(eq(t.wallets.userId, w.player.id))
    const wallet = await walletOf(tx, w.player.id)
    const voided = await voidAndRefundMatkaBet(tx, bet.id, 'QA', w.operator)
    assert.deepEqual([voided.status, voided.actualWin], ['void', '0.00'])
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 0, 'the stake went back into a bonus wallet with no card')
    const [note] = await forfeitNotes(tx, wallet.id)
    assert.deepEqual([note.meta.kind, note.meta.forfeitedAmount, note.meta.bonusAwardId], ['refund', '10.00', award.id])
  })
})

test('Matka: an active card settles a bonus bet exactly as before (win into the bonus wallet, no note)', async (tc) => {
  freeze(tc)
  await rollback(db, async (tx) => {
    const w = await matkaWorld(tx)
    await bonusCard(tx, w.f.tenant, w.player.id)
    const bet = await w.place('BONUS', 10)
    const wallet = await walletOf(tx, w.player.id)
    await w.declare()
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), Number(wallet.bonus) + 90)
    assert.equal((await w.bet(bet.id)).actualWin, '90.00')
    assert.equal((await forfeitNotes(tx, wallet.id)).length, 0)
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// Casino (GAP and GMAG callbacks)
// ---------------------------------------------------------------------------------------------------------------------
const gap = await import('../domains/casino/gapCasinoService.js')
const gmag = await import('../domains/casino/gmagCasinoService.js')

async function casinoWorld(tx: any, provider: 'gapcasino' | 'gmagcasino', funding: 'cash' | 'bonus') {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  await tx.update(t.wallets).set({ cash: '10000', bonus: '10000' }).where(eq(t.wallets.userId, player.id))
  const [apiProvider] = await tx.insert(t.casinoApiProviders).values({ key: provider, name: 'Wagering QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Wagering QA' } }).returning()
  const code = randomUUID(), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'Wagering QA Vendor', slug: code }).returning()
  await tx.insert(t.casinoGames).values({ apiProviderId: apiProvider.id, vendorId: vendor.id, mainCategory: 'casino', externalId: code, slug: code, name: 'Wagering QA Game' })
  const token = randomUUID()
  await tx.insert(t.userCasinoSessions).values({ tenant: f.tenant, userId: player.id, token, providerKey: provider, walletType: funding, expiresAt: new Date(Date.now() + 3600000) })
  const send = async (kind: 'bet' | 'win' | 'cancel', id: string, amount: number) => {
    const response: any = provider === 'gapcasino'
      ? await (async () => {
          const body = { userId: player.id, token, gameId: code, transactionId: id, roundId: 'round-' + id }
          return kind === 'bet' ? gap.handleDebit({ ...body, debitAmount: amount }) : kind === 'win' ? gap.handleCredit({ ...body, creditAmount: amount, reqId: 'win-' + id }) : gap.handleRollback({ ...body, reqId: 'cancel-' + id })
        })()
      : await gmag.handleGmagTransaction({ brandId: 'isolated', requestId: randomUUID(), playerId: `${player.id}_0000`, playerSessionId: token, gameCode: code, trans: [{ seq: 1, transId: kind === 'bet' ? id : kind + '-' + id, referenceId: id, roundId: 'round-' + id, transType: kind, amount, transTime: new Date().toISOString(), endRound: kind === 'win' ? 1 : 0 }] })
    assert.equal(provider === 'gapcasino' ? response.status : response.error, provider === 'gapcasino' ? 'OP_SUCCESS' : '0', JSON.stringify(response))
    return response
  }
  const betOf = async (id: string) => (await tx.select().from(t.casinoBets).where(and(eq(t.casinoBets.userId, player.id), eq(t.casinoBets.transactionId, id))))[0]
  return { f, player, send, betOf, ref: provider === 'gapcasino' ? 'gap' : 'gmag' }
}

for (const provider of ['gapcasino', 'gmagcasino'] as const) {
  test(`${provider}: a bonus round counts once, under casino:<provider>:<bet id>`, async () => {
    await rollback(db, async (tx) => {
      const w = await casinoWorld(tx, provider, 'bonus')
      const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
      routeDbToTransaction(mock, db, tx)
      await w.send('bet', 'r1', 100)
      await w.send('win', 'r1', 150)
      const bet = await w.betOf('r1')
      assert.equal(Number((await card(tx, award.id)).currentWagering), 100)
      assert.deepEqual((await contributions(tx, award.id)).map((r: any) => [r.betRef, r.amount]), [[`casino:${w.ref}:${bet.id}`, '100.00']])
      assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 10050)
      mock.restoreAll()
    })
  })

  test(`${provider}: a bonus win after the card expired pays into no wallet, with a ledger note`, async () => {
    await rollback(db, async (tx) => {
      const w = await casinoWorld(tx, provider, 'bonus')
      const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
      routeDbToTransaction(mock, db, tx)
      await w.send('bet', 'r1', 100)
      await tx.update(t.bonusAwards).set({ status: 'expired' }).where(eq(t.bonusAwards.id, award.id))
      await tx.update(t.wallets).set({ bonus: '0' }).where(eq(t.wallets.userId, w.player.id))
      await w.send('win', 'r1', 150)
      const wallet = await walletOf(tx, w.player.id)
      assert.equal(Number(wallet.bonus), 0, 'the late win was paid into the bonus wallet')
      const bet = await w.betOf('r1')
      const [note] = await forfeitNotes(tx, wallet.id)
      assert.ok(note, 'no forfeit note')
      assert.deepEqual([note.meta.kind, note.meta.betRef, note.meta.bonusAwardId, note.meta.forfeitedAmount], ['win', `casino:${w.ref}:${bet.id}`, award.id, '150.00'])
      mock.restoreAll()
    })
  })

  test(`${provider}: refunding a bonus stake after the card was forfeited puts nothing back, with a ledger note`, async () => {
    await rollback(db, async (tx) => {
      const w = await casinoWorld(tx, provider, 'bonus')
      const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
      routeDbToTransaction(mock, db, tx)
      await w.send('bet', 'r1', 100)
      await tx.update(t.bonusAwards).set({ status: 'cancelled' }).where(eq(t.bonusAwards.id, award.id))
      await tx.update(t.wallets).set({ bonus: '0' }).where(eq(t.wallets.userId, w.player.id))
      await w.send('cancel', 'r1', 100)
      const wallet = await walletOf(tx, w.player.id)
      assert.equal(Number(wallet.bonus), 0)
      const [note] = await forfeitNotes(tx, wallet.id)
      assert.deepEqual([note?.meta.kind, note?.meta.forfeitedAmount], ['refund', '100.00'])
      mock.restoreAll()
    })
  })

  test(`${provider}: a bonus win after the card completed is credited as before`, async () => {
    await rollback(db, async (tx) => {
      const w = await casinoWorld(tx, provider, 'bonus')
      const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
      routeDbToTransaction(mock, db, tx)
      await w.send('bet', 'r1', 100)
      await tx.update(t.bonusAwards).set({ status: 'completed', completedAt: new Date() }).where(eq(t.bonusAwards.id, award.id))
      await w.send('win', 'r1', 150)
      const wallet = await walletOf(tx, w.player.id)
      assert.equal(Number(wallet.bonus), 10000 - 100 + 150, 'a win after the card completed was not credited as before')
      assert.equal((await forfeitNotes(tx, wallet.id)).length, 0)
      mock.restoreAll()
    })
  })

  test(`${provider}: bonus money no card funded is credited as before (no card; a card that ended before the bet; one activated after it)`, async () => {
    await rollback(db, async (tx) => {
      const w = await casinoWorld(tx, provider, 'bonus')
      routeDbToTransaction(mock, db, tx)
      // No card at all (a manual bonus-wallet credit).
      await w.send('bet', 'r1', 100)
      await w.send('win', 'r1', 150)
      // A card that expired before the bet was placed did not fund it.
      const old = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
      await tx.update(t.bonusAwards).set({ status: 'expired', completedAt: new Date('2026-10-25T00:00:00Z') }).where(eq(t.bonusAwards.id, old.id))
      await w.send('bet', 'r2', 100)
      // A card activated after the bet did not fund it either, even once it is forfeited.
      const later = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
      await tx.update(t.bonusAwards).set({ status: 'cancelled', activatedAt: new Date(Date.now() + 60_000), completedAt: new Date(Date.now() + 120_000) }).where(eq(t.bonusAwards.id, later.id))
      await w.send('win', 'r2', 150)
      await w.send('bet', 'r3', 100)
      await w.send('cancel', 'r3', 100)
      const wallet = await walletOf(tx, w.player.id)
      assert.equal(Number(wallet.bonus), 10000 + 50 + 50, 'bonus money no card funded was not credited as before')
      assert.equal((await forfeitNotes(tx, wallet.id)).length, 0)
      mock.restoreAll()
    })
  })

  test(`${provider}: a round staked before a main-wallet card was activated does not count toward it`, async () => {
    await rollback(db, async (tx) => {
      const w = await casinoWorld(tx, provider, 'cash')
      routeDbToTransaction(mock, db, tx)
      await w.send('bet', 'early', 100)
      await w.send('bet', 'late', 100)
      // Rows written in this transaction all carry its start time; the card is activated after it.
      const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino', wageringWallet: 'main' })
      await tx.update(t.bonusAwards).set({ activatedAt: new Date(Date.now() + 60_000) }).where(eq(t.bonusAwards.id, award.id))
      await w.send('win', 'early', 0)
      assert.equal(Number((await card(tx, award.id)).currentWagering), 0, 'a round staked before the activation counted')
      // The same round placed after the activation counts.
      await tx.update(t.bonusAwards).set({ activatedAt: new Date('2026-01-01T00:00:00Z') }).where(eq(t.bonusAwards.id, award.id))
      await w.send('win', 'late', 0)
      assert.equal(Number((await card(tx, award.id)).currentWagering), 100)
      mock.restoreAll()
    })
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Casino (QTech callbacks)
// ---------------------------------------------------------------------------------------------------------------------
const qt = await import('../domains/casino/qtechCasinoService.js')

async function qtechWorld(tx: any, funding: 'cash' | 'bonus') {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  await tx.update(t.wallets).set({ cash: '10000', bonus: '10000' }).where(eq(t.wallets.userId, player.id))
  const [api] = await tx.insert(t.casinoApiProviders).values({ key: 'qtechcasino', name: 'Wagering QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Wagering QA' } }).returning()
  const code = 'QT-' + randomUUID(), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'QTech wagering QA', slug: code }).returning()
  await tx.insert(t.casinoGames).values({ apiProviderId: api.id, vendorId: vendor.id, mainCategory: 'casino', externalId: code, slug: code, name: 'QTech wagering QA game' })
  const token = randomUUID()
  await tx.insert(t.userCasinoSessions).values({ tenant: f.tenant, userId: player.id, token, providerKey: 'qtechcasino', walletType: funding, expiresAt: new Date(Date.now() + 3600000) })
  const playerId = String(player.id)
  const okay = (response: any) => { assert.ok(response.statusCode === 200 || response.statusCode === 201, JSON.stringify(response)); return response }
  const debit = async (txnId: string, roundId: string, amount: number, completed: 'true' | 'false' = 'false') =>
    okay(await qt.handleQtechDebit({ txnType: 'DEBIT', txnId, playerId, roundId, amount, currency: 'INR', gameId: code, completed } as any, token))
  const credit = async (txnId: string, roundId: string, amount: number, betId: string) =>
    okay(await qt.handleQtechCredit({ txnType: 'CREDIT', txnId, playerId, roundId, amount, currency: 'INR', gameId: code, completed: 'true', betId } as any, token))
  const refund = async (betId: string, txnId: string, roundId: string) =>
    okay(await qt.handleQtechRollback({ betId, txnId, playerId, roundId, amount: 0, currency: 'INR', gameId: code, completed: 'true' } as any, token))
  const betOf = async (txnId: string) => (await tx.select().from(t.casinoBets).where(and(eq(t.casinoBets.userId, player.id), eq(t.casinoBets.transactionId, txnId))))[0]
  return { f, player, debit, credit, refund, betOf }
}

test('qtech: a round counts once; the rollback of a withdrawal that settled itself takes its wagering back off an active card', async () => {
  await rollback(db, async (tx) => {
    const w = await qtechWorld(tx, 'bonus')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    routeDbToTransaction(mock, db, tx)
    await w.debit('a', 'round-a', 100)
    await w.credit('win-a', 'round-a', 150, 'a')
    const a = await w.betOf('a')
    // completed="true": the withdrawal settles its bet lost at once and counts it then.
    await w.debit('b', 'round-b', 40, 'true')
    const b = await w.betOf('b')
    assert.equal(Number((await card(tx, award.id)).currentWagering), 140)
    assert.deepEqual((await contributions(tx, award.id)).map((r: any) => r.betRef).sort(), [`casino:qtech:${a.id}`, `casino:qtech:${b.id}`].sort())

    await w.refund('b', 'rb-b', 'round-b')
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100, 'the refunded stake still counts')
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 10000 - 100 + 150, 'the stake came back to the active card')
    mock.restoreAll()
  })
})

test('qtech: a bonus win after the card expired pays into no wallet, with a ledger note', async () => {
  await rollback(db, async (tx) => {
    const w = await qtechWorld(tx, 'bonus')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    routeDbToTransaction(mock, db, tx)
    await w.debit('a', 'round-a', 100)
    await tx.update(t.bonusAwards).set({ status: 'expired' }).where(eq(t.bonusAwards.id, award.id))
    await tx.update(t.wallets).set({ bonus: '0' }).where(eq(t.wallets.userId, w.player.id))
    await w.credit('win-a', 'round-a', 150, 'a')
    const wallet = await walletOf(tx, w.player.id)
    assert.equal(Number(wallet.bonus), 0)
    const [note] = await forfeitNotes(tx, wallet.id)
    assert.deepEqual([note?.meta.kind, note?.meta.forfeitedAmount, note?.meta.bonusAwardId], ['win', '150.00', award.id])
    mock.restoreAll()
  })
})

test('qtech: a bonus win after the card completed, or with no card at all, is credited as before', async () => {
  await rollback(db, async (tx) => {
    const w = await qtechWorld(tx, 'bonus')
    routeDbToTransaction(mock, db, tx)
    await w.debit('a', 'round-a', 100)
    await w.credit('win-a', 'round-a', 150, 'a')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    await w.debit('b', 'round-b', 100)
    await tx.update(t.bonusAwards).set({ status: 'completed', completedAt: new Date() }).where(eq(t.bonusAwards.id, award.id))
    await w.credit('win-b', 'round-b', 150, 'b')
    const wallet = await walletOf(tx, w.player.id)
    assert.equal(Number(wallet.bonus), 10000 + 50 + 50, 'a win was not credited as before')
    assert.equal((await forfeitNotes(tx, wallet.id)).length, 0)
    mock.restoreAll()
  })
})

test('qtech: a round staked before a main-wallet card was activated does not count toward it', async () => {
  await rollback(db, async (tx) => {
    const w = await qtechWorld(tx, 'cash')
    routeDbToTransaction(mock, db, tx)
    await w.debit('a', 'round-a', 100)
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino', wageringWallet: 'main' })
    await tx.update(t.bonusAwards).set({ activatedAt: new Date(Date.now() + 60_000) }).where(eq(t.bonusAwards.id, award.id))
    await w.credit('win-a', 'round-a', 0, 'a')
    assert.equal(Number((await card(tx, award.id)).currentWagering), 0, 'a round staked before the activation counted')
    mock.restoreAll()
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// Casino (PGA callbacks)
// ---------------------------------------------------------------------------------------------------------------------
const pga = await import('../domains/casino/pgaCasinoService.js')
const pgaSchemas = await import('../domains/casino/pgaCallbackSchemas.js')
delete process.env.ADMIN_BASE_URL
Object.assign(process.env, { PGA_API_BASE_URL: 'https://pga.invalid/v1', PGA_SITE_ID: 'site-wallet-qa', PGA_API_KEY: 'st_wallet_qa', PGA_API_SECRET: 'wallet-qa-secret' })

async function pgaWorld(tx: any, funding: 'cash' | 'bonus') {
  const f = await fixture(tx)
  const player = await f.player('REGULAR')
  await tx.update(t.wallets).set({ cash: '10000', bonus: '10000', exposure: '0' }).where(eq(t.wallets.userId, player.id))
  const [api] = await tx.insert(t.casinoApiProviders).values({ key: 'pgacasino', name: 'Wagering QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Wagering QA' } }).returning()
  const code = 'qa_' + randomUUID().slice(0, 12), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'PGA wagering QA', slug: 'pga-' + code }).returning()
  const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: api.id, vendorId: vendor.id, mainCategory: 'slots', externalId: 'pga_' + code, slug: code, name: 'PGA wagering QA game' }).returning()
  const sessionId = 'sess-' + randomUUID()
  await tx.insert(t.pgaSessions).values({ tenant: f.tenant, userId: player.id, launchRef: randomUUID(), sessionId, walletType: funding, gameId: game.id, gameCode: code })
  const playerId = String(player.id)
  const okay = (response: any) => { assert.equal(response.code, 'OK', JSON.stringify(response)); return response }
  const transaction = async (txId: string, body: Record<string, unknown>) => okay(await pga.handlePgaTransaction(pgaSchemas.pgaTransactionSchema.parse({
    txId, traceId: 'trace-' + txId, attempt: 1, siteId: 'site-qa', sessionId, playerId, providerId: 'qa', gameCode: code,
    gameType: 'slots', roundId: null, roundClosed: false, roundType: 'NORMAL', currency: 'INR', transactionTime: '2026-12-05T10:00:00.000Z', ...body,
  })))
  const debit = (txId: string, roundId: string, n: number) => transaction(txId, { roundId, debit: { amount: n.toFixed(2), kind: 'BET' } })
  const credit = (txId: string, roundId: string, n: number) => transaction(txId, { roundId, roundClosed: true, credit: { amount: n.toFixed(2), kind: 'WIN' } })
  const reverse = async (txId: string, refTxId: string) => okay(await pga.handlePgaRollback(pgaSchemas.pgaRollbackSchema.parse({
    txId, refTxId, traceId: 'trace-' + txId, attempt: 1, siteId: 'site-qa', playerId, providerId: 'qa', currency: 'INR',
    reason: 'PROVIDER_CANCEL', transactionTime: '2026-12-05T10:05:00.000Z',
  })))
  const round = async (roundId: string) => (await tx.select().from(t.casinoBets).where(and(eq(t.casinoBets.userId, player.id), eq(t.casinoBets.gameRoundId, roundId))))[0]
  return { f, player, debit, credit, reverse, round }
}
const unreversed = async (tx: any, awardId: number) => (await contributions(tx, awardId)).filter((r: any) => r.reversedAt == null)

test('pga: a settled round counts each growth once; a stake rolled back later takes the difference back off an active card', async () => {
  await rollback(db, async (tx) => {
    const w = await pgaWorld(tx, 'bonus')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    routeDbToTransaction(mock, db, tx)
    await w.debit('d1', 'r1', 100)
    await w.credit('c1', 'r1', 250)
    const r1 = await w.round('r1')
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100)
    assert.deepEqual((await unreversed(tx, award.id)).map((r: any) => r.betRef), [`casino:pga:${r1.id}:c1`])
    await w.debit('d2', 'r1', 50)
    assert.equal(Number((await card(tx, award.id)).currentWagering), 150)
    await w.reverse('rb2', 'd2')
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100, 'the rolled-back stake still counts')
    const live = await unreversed(tx, award.id)
    assert.equal(live.reduce((sum: number, r: any) => sum + Number(r.amount), 0), 100)
    mock.restoreAll()
  })
})

test('pga: a bonus win after the card expired pays into no wallet, and rolling it back takes nothing', async () => {
  await rollback(db, async (tx) => {
    const w = await pgaWorld(tx, 'bonus')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    routeDbToTransaction(mock, db, tx)
    await w.debit('d1', 'r1', 100)
    await tx.update(t.bonusAwards).set({ status: 'expired' }).where(eq(t.bonusAwards.id, award.id))
    await tx.update(t.wallets).set({ bonus: '0' }).where(eq(t.wallets.userId, w.player.id))
    await w.credit('c1', 'r1', 250)
    const wallet = await walletOf(tx, w.player.id)
    assert.equal(Number(wallet.bonus), 0, 'the late win was paid into the bonus wallet')
    const [note] = await forfeitNotes(tx, wallet.id)
    assert.deepEqual([note?.meta.kind, note?.meta.forfeitedAmount, note?.meta.bonusAwardId], ['win', '250.00', award.id])
    await w.reverse('rb1', 'c1')
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 0, 'a win that was never paid was taken back')
    mock.restoreAll()
  })
})

test('pga: rolling back a bonus stake after the card was forfeited puts nothing back, with a ledger note', async () => {
  await rollback(db, async (tx) => {
    const w = await pgaWorld(tx, 'bonus')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    routeDbToTransaction(mock, db, tx)
    await w.debit('d1', 'r1', 100)
    await tx.update(t.bonusAwards).set({ status: 'cancelled' }).where(eq(t.bonusAwards.id, award.id))
    await tx.update(t.wallets).set({ bonus: '0' }).where(eq(t.wallets.userId, w.player.id))
    await w.reverse('rb1', 'd1')
    const wallet = await walletOf(tx, w.player.id)
    assert.equal(Number(wallet.bonus), 0)
    const [note] = await forfeitNotes(tx, wallet.id)
    assert.deepEqual([note?.meta.kind, note?.meta.forfeitedAmount], ['refund', '100.00'])
    mock.restoreAll()
  })
})

test('pga: a bonus win paid while the card was active is not clawed back once the card closed', async () => {
  await rollback(db, async (tx) => {
    const w = await pgaWorld(tx, 'bonus')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    routeDbToTransaction(mock, db, tx)
    await w.debit('d1', 'r1', 100)
    await w.credit('c1', 'r1', 250)
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 10150)
    await tx.update(t.bonusAwards).set({ status: 'expired' }).where(eq(t.bonusAwards.id, award.id))
    await tx.update(t.wallets).set({ bonus: '0' }).where(eq(t.wallets.userId, w.player.id))
    await w.reverse('rb1', 'c1')
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 0, 'the win was clawed back from a wallet its card no longer holds')
    mock.restoreAll()
  })
})

test('pga: after the card completed, a win is credited as before and a rolled-back stake comes back', async () => {
  await rollback(db, async (tx) => {
    const w = await pgaWorld(tx, 'bonus')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    routeDbToTransaction(mock, db, tx)
    await w.debit('d1', 'r1', 100)
    await w.debit('d2', 'r2', 50)
    await tx.update(t.bonusAwards).set({ status: 'completed', completedAt: new Date() }).where(eq(t.bonusAwards.id, award.id))
    await w.credit('c1', 'r1', 250)
    await w.reverse('rb2', 'd2')
    const wallet = await walletOf(tx, w.player.id)
    assert.equal(Number(wallet.bonus), 10000 - 100 + 250, 'a win or a refunded stake after the card completed was not credited as before')
    assert.equal((await forfeitNotes(tx, wallet.id)).length, 0)
    mock.restoreAll()
  })
})

test('pga: a win rolled back after its card completed is not clawed back; the re-sent win is not paid twice, a bigger one pays the difference', async () => {
  await rollback(db, async (tx) => {
    const w = await pgaWorld(tx, 'bonus')
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino' })
    routeDbToTransaction(mock, db, tx)
    await w.debit('d1', 'r1', 100)
    await w.credit('c1', 'r1', 250)
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 10150)
    await tx.update(t.bonusAwards).set({ status: 'completed', completedAt: new Date() }).where(eq(t.bonusAwards.id, award.id))
    await w.reverse('rb1', 'c1')
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 10150, 'a win of a completed card was clawed back')
    await w.credit('c2', 'r1', 250)
    const wallet = await walletOf(tx, w.player.id)
    assert.equal(Number(wallet.bonus), 10150, 'the re-sent win was paid twice')
    const notes = await forfeitNotes(tx, wallet.id)
    assert.deepEqual(notes.map((n: any) => [n.meta.kind, n.meta.reason, n.meta.forfeitedAmount]), [['win', 'already_paid', '250.00']])
    // The round's win grows past what the player already holds: only the difference is paid.
    await w.credit('c3', 'r1', 100)
    assert.equal(Number((await walletOf(tx, w.player.id)).bonus), 10250)
    mock.restoreAll()
  })
})

test('pga: a round staked before a main-wallet card was activated does not count toward it', async () => {
  await rollback(db, async (tx) => {
    const w = await pgaWorld(tx, 'cash')
    routeDbToTransaction(mock, db, tx)
    await w.debit('d1', 'r1', 100)
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino', wageringWallet: 'main' })
    await tx.update(t.bonusAwards).set({ activatedAt: new Date(Date.now() + 60_000) }).where(eq(t.bonusAwards.id, award.id))
    await w.credit('c1', 'r1', 0)
    assert.equal(Number((await card(tx, award.id)).currentWagering), 0, 'a round staked before the activation counted')
    mock.restoreAll()
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// Casino bet tool (cash only)
// ---------------------------------------------------------------------------------------------------------------------
const betTool = await import('../services/casinoBetToolService.js')

test('casino bet tool: a settled bet counts once under casino:tool:<bet id>, only toward a card activated before it', async () => {
  await rollback(db, async (tx) => {
    const w = await casinoWorld(tx, 'gmagcasino', 'cash')
    const [game] = await tx.select().from(t.casinoGames).where(eq(t.casinoGames.name, 'Wagering QA Game')).orderBy(sql`${t.casinoGames.id} desc`).limit(1)
    const placeRow = async () => (await tx.insert(t.casinoBets).values({
      tenant: w.f.tenant, whitelabelId: w.f.tenant, userId: w.player.id, gameId: game.id, vendorId: game.vendorId, vendorName: 'Wagering QA Vendor',
      stake: '100', status: 'active', walletType: 'cash', currency: 'INR', excludeFromAdminRunning: true,
      transactionId: 'tool-' + randomUUID(), gameRoundId: 'tool-' + randomUUID(),
    }).returning())[0]
    const early = await placeRow()
    const award = await bonusCard(tx, w.f.tenant, w.player.id, { domain: 'casino', wageringWallet: 'main' })
    await tx.update(t.bonusAwards).set({ activatedAt: new Date(Date.now() + 60_000) }).where(eq(t.bonusAwards.id, award.id))
    routeDbToTransaction(mock, db, tx)
    await betTool.toolSettleCasinoBet({ tenant: w.f.tenant, whitelabelId: w.f.tenant, userId: w.player.id, betId: early.id, outcome: 'lost' })
    assert.equal(Number((await card(tx, award.id)).currentWagering), 0, 'a bet placed before the activation counted')

    await tx.update(t.bonusAwards).set({ activatedAt: new Date('2026-01-01T00:00:00Z') }).where(eq(t.bonusAwards.id, award.id))
    const late = await placeRow()
    await betTool.toolSettleCasinoBet({ tenant: w.f.tenant, whitelabelId: w.f.tenant, userId: w.player.id, betId: late.id, outcome: 'won', payout: 150 })
    assert.equal(Number((await card(tx, award.id)).currentWagering), 100)
    assert.deepEqual((await contributions(tx, award.id)).map((r: any) => r.betRef), [`casino:tool:${late.id}`])
    mock.restoreAll()
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// 3. Concurrency: separate connections, so the rows are committed (fresh QA tenant) and deleted afterwards.
// ---------------------------------------------------------------------------------------------------------------------
test('concurrent stakes of one player all land; repeated callbacks count once; the card completes and releases exactly once', async () => {
  const tenant = 'wager-race-' + randomUUID().slice(0, 12)
  const ids: { userId?: number; walletId?: number; awardId?: number; campaignId?: number } = {}
  try {
    await db.transaction(async (tx: any) => {
      await tx.insert(t.whitelabels).values({ id: tenant, name: 'Wagering race QA', domain: tenant + '.invalid', creditLimit: '100000', creditAvailable: '100000' })
      await tx.insert(t.appConfigs).values({ whitelabelId: tenant, casinoEnabled: true, maintenance: false, baseCurrency: 'INR' })
      const [user] = await tx.insert(t.users).values({ tenant, name: 'Wagering race fixture', phone: '0000000000', passwordHash: 'not-a-real-login', playerType: 'REGULAR', status: 'active' }).returning()
      const [wallet] = await tx.insert(t.wallets).values({ tenant, userId: user.id, cash: '0', bonus: '1000', currency: 'INR' }).returning()
      const [campaign] = await tx.insert(t.bonusCampaigns).values({ tenant, name: 'Race QA', domain: 'casino', type: 'direct_amount', status: 'active', currency: 'INR', distributionType: 'roll_over', releaseType: 'bonus_amount_only', wageringWallet: 'bonus', rulesJson: {} }).returning()
      const [award] = await tx.insert(t.bonusAwards).values({ userId: user.id, campaignId: campaign.id, domain: 'casino', type: 'direct_amount', status: 'active', amount: '100', wageringReq: '800', currentWagering: '0', distributionType: 'roll_over', releaseType: 'bonus_amount_only', wageringWallet: 'bonus', activatedAt: new Date('2026-01-01T00:00:00Z') }).returning()
      Object.assign(ids, { userId: user.id, walletId: wallet.id, awardId: award.id, campaignId: campaign.id })
    })
    // Warm the pool: cold connections stagger the calls and the race never happens.
    await Promise.all(Array.from({ length: 16 }, () => pool.query('SELECT pg_sleep(0.05)')))

    // Eight bets of 100 (exactly the 800 needed), each also delivered a second time at once (a duplicated callback).
    const calls: Promise<void>[] = []
    for (let i = 0; i < 8; i++) for (let copy = 0; copy < 2; copy++) {
      calls.push(updateBonusWagering(ids.userId!, tenant, 100, 'casino', undefined, 'bonus', undefined, { betRef: `casino:gap:race-${i}` }))
    }
    await Promise.all(calls)

    const [award] = await db.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, ids.awardId!))
    assert.equal(Number(award.currentWagering), 800, 'a concurrent stake was lost or a repeat counted')
    assert.equal(award.status, 'completed')
    assert.equal((await db.select().from(bonusWageringContributions).where(eq(bonusWageringContributions.awardId, ids.awardId!))).length, 8)
    const [wallet] = await db.select().from(t.wallets).where(eq(t.wallets.id, ids.walletId!))
    assert.deepEqual([Number(wallet.cash), Number(wallet.bonus)], [100, 0], 'the bonus was released more or less than once')
    const releases = (await db.select().from(t.walletLedger).where(eq(t.walletLedger.walletId, ids.walletId!))).filter((r: any) => r.walletType === 'cash' && r.direction === 'credit')
    assert.equal(releases.length, 1, 'the release was written more than once')
  } finally {
    // Only rows this test created, by their own ids (never audit rows).
    await pool.query('DELETE FROM wallet_ledger WHERE wallet_id = $1', [ids.walletId ?? -1])
    await pool.query('DELETE FROM ledger_entries WHERE wallet_id = $1', [ids.walletId ?? -1])
    await pool.query('DELETE FROM bonus_awards WHERE id = $1', [ids.awardId ?? -1])
    await pool.query('DELETE FROM bonus_campaigns WHERE id = $1', [ids.campaignId ?? -1])
    await pool.query('DELETE FROM wallets WHERE id = $1', [ids.walletId ?? -1])
    await pool.query('DELETE FROM users WHERE id = $1', [ids.userId ?? -1])
    await pool.query('DELETE FROM agent_credit_ledger WHERE tenant_id = $1', [tenant])
    await pool.query('DELETE FROM app_configs WHERE whitelabel_id = $1', [tenant])
    await pool.query('DELETE FROM whitelabels WHERE id = $1', [tenant])
  }
})
