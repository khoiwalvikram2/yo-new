import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'

// QTech wallet handlers against the isolated QA database; every test runs in a transaction that
// is rolled back. Credit players' chips are wallet cash (GW rule), so they stake, win and are
// refunded in cash whatever wallet the launch session names.
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const qt = await import('./qtechCasinoService.js')
test.before(() => guard(pool)); test.after(() => pool.end()); test.afterEach(() => mock.restoreAll())

type Funding = 'cash' | 'bonus' | 'referralBonus'
const kinds: Array<{ name: string; type: string; funding: Funding }> = [
  { name: 'cash player', type: 'REGULAR', funding: 'cash' },
  { name: 'bonus-wallet player', type: 'REGULAR', funding: 'bonus' },
  { name: 'referral-bonus player', type: 'REGULAR', funding: 'referralBonus' },
  { name: 'agent credit player on a bonus session', type: 'AGENT_CREDIT', funding: 'bonus' },
  { name: 'whitelabel credit player on a referral session', type: 'WHITELABEL_CREDIT', funding: 'referralBonus' },
]
const isCredit = (type: string) => type === 'AGENT_CREDIT' || type === 'WHITELABEL_CREDIT'

async function setup(tx: any, type = 'REGULAR', funding: Funding = 'cash') {
  const f = await fixture(tx)
  const owner = type === 'AGENT_CREDIT' ? await f.agent('CREDIT') : type.includes('AGENT') ? await f.agent(type.startsWith('SHARING') ? 'SHARING' : 'COMMISSION') : undefined
  const player = await f.player(type, owner)
  await tx.update(t.wallets).set({ cash: '10000', bonus: '10000', referralBonus: '10000' }).where(eq(t.wallets.userId, player.id))
  const [api] = await tx.insert(t.casinoApiProviders).values({ key: 'qtechcasino', name: 'Isolated QTech QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Isolated QTech QA' } }).returning()
  const code = 'QT-' + randomUUID(), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'QTech QA vendor', slug: code }).returning()
  const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: api.id, vendorId: vendor.id, mainCategory: 'casino', externalId: code, slug: code, name: 'QTech QA game' }).returning()
  const token = randomUUID()
  await tx.insert(t.userCasinoSessions).values({ tenant: f.tenant, userId: player.id, token, providerKey: 'qtechcasino', walletType: funding, expiresAt: new Date(Date.now() + 3600000) })
  routeDbToTransaction(mock, db, tx)
  const playerId = String(player.id)
  const spent: Funding = isCredit(type) ? 'cash' : funding
  const wallet = async () => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, player.id)))[0]
  const bets = async () => tx.select().from(t.casinoBets).where(eq(t.casinoBets.userId, player.id))
  const bet = async (txnId: string) => (await bets()).find((b: any) => b.transactionId === txnId)
  const debit = (txnId: string, roundId: string, amount: number, extra: Record<string, unknown> = {}, session: string = token) =>
    qt.handleQtechDebit({ txnType: 'DEBIT', txnId, playerId, roundId, amount, currency: 'INR', gameId: code, completed: 'false', ...extra } as any, session)
  const credit = (txnId: string, roundId: string, amount: number, completed: 'true' | 'false' = 'true', extra: Record<string, unknown> = {}, session: string | undefined = token) =>
    qt.handleQtechCredit({ txnType: 'CREDIT', txnId, playerId, roundId, amount, currency: 'INR', gameId: code, completed, ...extra } as any, session)
  const refund = (betId: string, txnId: string, roundId: string, extra: Record<string, unknown> = {}, session: string | undefined = token) =>
    qt.handleQtechRollback({ betId, txnId, playerId, roundId, amount: 0, currency: 'INR', gameId: code, completed: 'true', ...extra } as any, session)
  return { ...f, makePlayer: f.player, player, playerId, game, code, token, spent, wallet, bets, bet, debit, credit, refund }
}

function created(response: any, status = 201) {
  assert.equal(response.statusCode, status, JSON.stringify(response))
  assert.equal(typeof response.body.balance, 'number', JSON.stringify(response))
  assert.equal(response.body.currency, 'INR')
  return response.body
}
function refused(response: any, code: string, status: number) {
  assert.equal(response.statusCode, status, JSON.stringify(response))
  assert.deepEqual(Object.keys(response.body).sort(), ['code', 'message'])
  assert.equal(response.body.code, code, JSON.stringify(response))
}

for (const kind of kinds) {
  test(`${kind.name}: debit, replay, win, loss, refund and replays reconcile the wallet exactly`, async () => {
    await rollback(db, async (tx) => {
      const f = await setup(tx, kind.type, kind.funding)
      const a = created(await f.debit('a', 'round-a', 100))
      assert.equal(a.balance, 9900)
      assert.equal(typeof a.referenceId, 'string')
      created(await f.debit('b', 'round-b', 200)); const c = created(await f.debit('c', 'round-c', 300))
      assert.equal(c.balance, 9400)
      assert.equal(Number((await f.wallet())[f.spent]), 9400)

      const replay = created(await f.debit('a', 'round-a', 100))
      assert.equal(replay.referenceId, a.referenceId, 'a replayed withdrawal answers with the original reference')
      assert.equal(Number((await f.wallet())[f.spent]), 9400, 'and takes nothing again')

      const win = created(await f.credit('win-a', 'round-a', 250, 'true', { betId: 'a' }))
      assert.equal(win.referenceId, a.referenceId)
      created(await f.credit('win-b', 'round-b', 0, 'true', { betId: 'b' }))
      const back = created(await f.refund('c', 'rb-c', 'round-c'), 200)
      assert.equal(back.referenceId, c.referenceId)

      const settled = await f.wallet()
      const winReplay = created(await f.credit('win-a', 'round-a', 250, 'true', { betId: 'a' }))
      assert.equal(winReplay.referenceId, win.referenceId)
      const backReplay = created(await f.refund('c', 'rb-c', 'round-c'), 200)
      assert.equal(backReplay.referenceId, back.referenceId)
      created(await f.refund('c', 'rb-c-other-id', 'round-c'), 200)
      const after = await f.wallet()
      for (const field of ['cash', 'bonus', 'referralBonus', 'referralBalance', 'exposure']) assert.equal(after[field], settled[field], 'replay moved ' + field)

      if (f.spent === 'referralBonus') {
        // Promotional principal: a win converts only its profit, into referral balance.
        assert.equal(Number(after.referralBonus), 9700); assert.equal(Number(after.referralBalance), 150)
      } else {
        assert.equal(Number(after[f.spent]), 9950); assert.equal(Number(after.referralBalance), 0)
      }
      for (const other of (['cash', 'bonus', 'referralBonus'] as const).filter((w) => w !== f.spent)) assert.equal(Number(after[other]), 10000, other)

      const rows = await f.bets()
      assert.deepEqual(rows.map((b: any) => b.status).sort(), ['lost', 'void', 'won'])
      const won = rows.find((b: any) => b.status === 'won'), lost = rows.find((b: any) => b.status === 'lost'), voided = rows.find((b: any) => b.status === 'void')
      assert.equal(Number(won.payout), 250); assert.equal(Number(won.netAmount), 150); assert.equal(won.resultTransactionId, 'win-a')
      assert.equal(Number(lost.payout), 0); assert.equal(Number(lost.netAmount), -200)
      assert.equal(voided.rollbackTransactionId, 'rb-c')
      assert.ok(rows.every((b: any) => b.providerId === f.game.apiProviderId), 'bets carry the QTech provider')
      assert.ok(rows.every((b: any) => b.walletType === f.spent), 'bets record the wallet they were staked from')

      // The refund is booked under the ORIGINAL bet's transaction id.
      const lines = await tx.select().from(t.walletLedger).where(eq(t.walletLedger.userId, f.player.id))
      const refunds = lines.filter((l: any) => l.category === 'casino_rollback')
      assert.equal(refunds.length, 1); assert.equal(refunds[0].referenceId, 'c'); assert.equal(Number(refunds[0].amount), 300)
      assert.equal(lines.filter((l: any) => l.category === 'casino_bet').length, 3)
      if (isCredit(kind.type)) assert.ok(lines.every((l: any) => l.walletType === 'cash'), 'credit players move cash only')
      mock.restoreAll()
    })
  })

  test(`${kind.name}: a multi-deposit round pays each deposit once and settles on the cumulative payout`, async () => {
    await rollback(db, async (tx) => {
      const f = await setup(tx, kind.type, kind.funding)
      const stake = created(await f.debit('m', 'round-m', 10))
      const referral = f.spent === 'referralBonus'
      const first = created(await f.credit('d1', 'round-m', 10, 'false', { betId: 'm' }))
      assert.equal(first.referenceId, stake.referenceId)
      assert.equal(first.balance, referral ? 9990 : 10000, 'an interim deposit is paid at once')
      assert.equal((await f.bet('m')).status, 'active', 'and leaves the round open')
      created(await f.credit('d2', 'round-m', 4, 'false', { betId: 'm' }))
      const last = created(await f.credit('d3', 'round-m', 5, 'true', { betId: 'm' }))
      assert.equal(last.balance, referral ? 9990 : 10009)
      const settled = await f.bet('m')
      assert.equal(settled.status, 'won'); assert.equal(Number(settled.payout), 19); assert.equal(Number(settled.netAmount), 9)
      assert.equal(settled.resultTransactionId, 'd3')

      const before = await f.wallet()
      for (const [id, amount, completed] of [['d1', 10, 'false'], ['d2', 4, 'false'], ['d3', 5, 'true']] as const) {
        const again = created(await f.credit(id, 'round-m', amount, completed, { betId: 'm' }))
        assert.equal(again.referenceId, stake.referenceId)
      }
      const after = await f.wallet()
      for (const field of ['cash', 'bonus', 'referralBonus', 'referralBalance']) assert.equal(after[field], before[field], 'replayed deposit moved ' + field)
      if (referral) assert.equal(Number(after.referralBalance), 9, 'profits 0 + 4 + 5 passed through once')
      mock.restoreAll()
    })
  })
}

for (const type of ['REGULAR', 'AGENT_CREDIT']) {
  test(`${type}: a withdrawal with completed=true settles lost at once, and its rollback still refunds`, async () => {
    await rollback(db, async (tx) => {
      const f = await setup(tx, type, 'cash')
      const loss = created(await f.debit('z', 'round-z', 50, { completed: 'true' }))
      assert.equal(loss.balance, 9950)
      const bet = await f.bet('z')
      assert.equal(bet.status, 'lost'); assert.equal(Number(bet.netAmount), -50); assert.equal(bet.resultTransactionId, 'z')
      // The zero deposit QT may still send to close the round moves nothing.
      assert.equal(created(await f.credit('close-z', 'round-z', 0)).balance, 9950)
      // QT rolls back a completed withdrawal it timed out on: the stake comes back once.
      const back = created(await f.refund('z', 'rb-z', 'round-z'), 200)
      assert.equal(back.referenceId, loss.referenceId); assert.equal(back.balance, 10000)
      assert.equal((await f.bet('z')).status, 'void')
      assert.equal(created(await f.refund('z', 'rb-z', 'round-z'), 200).balance, 10000)
      mock.restoreAll()
    })
  })
}

test('rollback: unknown bet, settled win, partial and full round rollbacks', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const unknown = created(await f.refund('never-placed', 'rb-x', 'round-x'), 200)
    assert.equal('referenceId' in unknown, false, 'a missing bet counts as rolled back, with no referenceId')
    assert.equal(unknown.balance, 10000)

    const w = created(await f.debit('w', 'round-w', 100)); created(await f.credit('win-w', 'round-w', 300, 'true', { betId: 'w' }))
    const afterWin = Number((await f.wallet()).cash)
    const late = created(await f.refund('w', 'rb-w', 'round-w'), 200)
    assert.equal(late.referenceId, w.referenceId)
    assert.equal(Number((await f.wallet()).cash), afterWin, 'a paid win is acknowledged, never reversed')
    assert.equal((await f.bet('w')).status, 'won')

    // Both bets of a round rolled back: a later deposit on it pays nothing.
    created(await f.debit('v1', 'round-v', 10)); created(await f.debit('v2', 'round-v', 20))
    created(await f.refund('v1', 'rb-v1', 'round-v'), 200); created(await f.refund('v2', 'rb-v2', 'round-v'), 200)
    const beforeVoid = Number((await f.wallet()).cash)
    created(await f.credit('win-v', 'round-v', 30, 'true'))
    assert.equal(Number((await f.wallet()).cash), beforeVoid, 'an all-void round is not paid')

    // One of two bets rolled back (manual 2.5 example 8): the deposit settles the other.
    created(await f.debit('p1', 'round-p', 10)); created(await f.debit('p2', 'round-p', 20))
    created(await f.refund('p2', 'rb-p2', 'round-p', { completed: 'false' }), 200)
    const beforePartial = Number((await f.wallet()).cash)
    created(await f.credit('win-p', 'round-p', 15, 'true', { betId: 'p1' }))
    assert.equal(Number((await f.wallet()).cash), beforePartial + 15)
    const p1 = await f.bet('p1')
    assert.equal(p1.status, 'won'); assert.equal(Number(p1.payout), 15); assert.equal(Number(p1.netAmount), 5)
    assert.equal((await f.bet('p2')).status, 'void')

    // A rollback after an interim deposit is acknowledged without returning the stake.
    created(await f.debit('i', 'round-i', 40)); created(await f.credit('interim-i', 'round-i', 25, 'false', { betId: 'i' }))
    const beforeInterim = Number((await f.wallet()).cash)
    created(await f.refund('i', 'rb-i', 'round-i'), 200)
    assert.equal(Number((await f.wallet()).cash), beforeInterim)
    assert.equal((await f.bet('i')).status, 'active')
    mock.restoreAll()
  })
})

test('deposits: unknown round, zero close, free rounds', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    refused(await f.credit('stray', 'no-such-round', 5), 'REQUEST_DECLINED', 400)
    const close = created(await f.credit('close', 'empty-round', 0))
    assert.equal(close.referenceId, 'close'); assert.equal(close.balance, 10000)
    assert.equal(created(await f.credit('close', 'empty-round', 0)).referenceId, 'close')
    // The refused deposit left no receipt: once its stake exists, the same txnId is paid.
    created(await f.debit('late-stake', 'no-such-round', 5))
    created(await f.credit('stray', 'no-such-round', 5, 'true', { betId: 'late-stake' }))
    assert.equal(Number((await f.wallet()).cash), 10000)

    refused(await f.debit('zero', 'round-zero', 0), 'REQUEST_DECLINED', 400)
    await tx.insert(t.casinoGameBetSettings).values({ tenantId: f.tenant, gameId: f.game.id, minStake: '5' })
    const free = created(await f.debit('fr', 'round-fr', 0, { bonusType: 'FREE_ROUND', bonusBetAmount: 2, bonusPromoCode: 'P1' }))
    assert.equal(free.balance, 10000)
    const freeBet = await f.bet('fr')
    assert.equal(Number(freeBet.stake), 0); assert.equal(freeBet.metadata.qtBonusType, 'FREE_ROUND')
    created(await f.credit('fr-win', 'round-fr', 7.5, 'true', { betId: 'fr', bonusType: 'FREE_ROUND' }))
    assert.equal(Number((await f.wallet()).cash), 10007.5)
    assert.equal((await f.bet('fr')).status, 'won')
    mock.restoreAll()
  })
})

test('insufficient funds and limits refuse the stake before any money moves', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    await tx.update(t.wallets).set({ cash: '500', exposure: '200' }).where(eq(t.wallets.userId, f.player.id))
    refused(await f.debit('short', 'round-short', 301), 'INSUFFICIENT_FUNDS', 400)
    created(await f.debit('fits', 'round-fits', 300))
    assert.equal(Number((await f.wallet()).cash), 200)
    await tx.update(t.wallets).set({ cash: '10000', exposure: '0' }).where(eq(t.wallets.userId, f.player.id))

    await tx.insert(t.casinoGameBetSettings).values({ tenantId: f.tenant, gameId: f.game.id, minStake: '5', maxStake: '50' })
    refused(await f.debit('big', 'round-big', 100), 'LIMIT_EXCEEDED', 400)
    refused(await f.debit('small', 'round-small', 1), 'LIMIT_EXCEEDED', 400)
    await tx.insert(t.playerLimits).values({ tenant: f.tenant, userId: f.player.id, maxBetCasino: '30' })
    refused(await f.debit('over-player-max', 'round-pm', 40), 'LIMIT_EXCEEDED', 400)
    created(await f.debit('ok', 'round-ok', 30))
    await tx.update(t.casinoGameBetSettings).set({ betEnabled: false }).where(eq(t.casinoGameBetSettings.gameId, f.game.id))
    refused(await f.debit('switched-off', 'round-off', 10), 'LIMIT_EXCEEDED', 400)

    assert.deepEqual((await f.bets()).map((b: any) => b.transactionId).sort(), ['fits', 'ok'])
    assert.equal(Number((await f.wallet()).cash), 9970)
    mock.restoreAll()
  })
})

test('the cooldown runs between rounds, not between the bets of one round', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    await tx.insert(t.playerLimits).values({ tenant: f.tenant, userId: f.player.id, cooldownSeconds: 3600 })
    created(await f.debit('c1', 'round-c', 10))
    created(await f.debit('c2', 'round-c', 10))
    refused(await f.debit('c3', 'round-next', 10), 'LIMIT_EXCEEDED', 400)
    mock.restoreAll()
  })
})

for (const type of ['REGULAR', 'AGENT_CREDIT']) {
  test(`${type}: a blocked player cannot stake, but open rounds still settle, refund and replay`, async () => {
    await rollback(db, async (tx) => {
      const f = await setup(tx, type)
      const a = created(await f.debit('a', 'round-a', 100)); created(await f.debit('b', 'round-b', 100))
      for (const flags of [{ casinoBetAllowed: false }, { casinoVisible: false }, { status: 'suspended' }]) {
        await f.flags(f.player.id, flags)
        refused(await f.debit('new-' + Object.keys(flags)[0], 'round-new', 10), 'ACCOUNT_BLOCKED', 403)
        refused(await qt.handleQtechVerifySession(f.playerId, f.token, f.code), 'ACCOUNT_BLOCKED', 403)
        await f.flags(f.player.id, { casinoBetAllowed: true, casinoVisible: true, status: 'active' })
      }
      if (type === 'AGENT_CREDIT') {
        await tx.update(t.agents).set({ status: 'SUSPENDED' }).where(eq(t.agents.id, f.player.agentId))
        refused(await f.debit('agent-suspended', 'round-new', 10), 'ACCOUNT_BLOCKED', 403)
      }
      await f.flags(f.player.id, { casinoBetAllowed: false, casinoVisible: false, status: 'suspended' })
      assert.equal(created(await f.debit('a', 'round-a', 100)).referenceId, a.referenceId, 'an accepted stake still replays')
      created(await f.credit('win-a', 'round-a', 300, 'true', { betId: 'a' }))
      created(await f.refund('b', 'rb-b', 'round-b'), 200)
      created(await qt.handleQtechBalance(f.playerId, f.token), 200)
      assert.equal(Number((await f.wallet()).cash), 10200)
      assert.equal((await f.bets()).length, 2)
      mock.restoreAll()
    })
  })
}

test('a currency that is not the player wallet currency is declined everywhere', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    created(await f.debit('a', 'round-a', 100))
    refused(await f.debit('usd', 'round-usd', 10, { currency: 'USD' }), 'REQUEST_DECLINED', 400)
    refused(await f.credit('win-usd', 'round-a', 10, 'true', { currency: 'USD' }), 'REQUEST_DECLINED', 400)
    refused(await f.refund('a', 'rb-usd', 'round-a', { currency: 'USD' }), 'REQUEST_DECLINED', 400)
    refused(await qt.handleQtechRewards({ rewardType: 'T', rewardTitle: 'Cup', txnId: 'rw-usd', playerId: f.playerId, amount: 5, currency: 'USD' } as any), 'REQUEST_DECLINED', 400)
    created(await f.debit('lower', 'round-lower', 10, { currency: 'inr' }))
    assert.equal(Number((await f.wallet()).cash), 9890)
    assert.equal((await f.bet('a')).status, 'active')
    mock.restoreAll()
  })
})

test('sessions: verify, balance and expiry', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'bonus')
    await tx.update(t.wallets).set({ cash: '700', bonus: '300', exposure: '100' }).where(eq(t.wallets.userId, f.player.id))
    assert.deepEqual(created(await qt.handleQtechVerifySession(f.playerId, f.token, f.code), 200), { balance: 300, currency: 'INR' })
    assert.equal(created(await qt.handleQtechBalance(f.playerId, f.token), 200).balance, 300, 'the session names the bonus wallet')
    assert.equal(created(await qt.handleQtechBalance(f.playerId, undefined), 200).balance, 600, 'no session: cash - exposure')
    assert.equal(created(await qt.handleQtechBalance(f.playerId, 'unknown-session'), 200).balance, 600)
    refused(await qt.handleQtechBalance('999999999', undefined), 'REQUEST_DECLINED', 400)
    refused(await qt.handleQtechVerifySession(f.playerId, 'unknown-session', f.code), 'INVALID_TOKEN', 400)
    refused(await qt.handleQtechVerifySession(String(f.player.id + 1), f.token, f.code), 'INVALID_TOKEN', 400)

    created(await f.debit('before-expiry', 'round-e', 50))
    await tx.update(t.userCasinoSessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(t.userCasinoSessions.token, f.token))
    refused(await qt.handleQtechVerifySession(f.playerId, f.token, f.code), 'INVALID_TOKEN', 400)
    refused(await f.debit('after-expiry', 'round-e2', 10), 'INVALID_TOKEN', 400)
    created(await f.debit('before-expiry', 'round-e', 50))
    assert.equal(created(await qt.handleQtechBalance(f.playerId, f.token), 200).balance, 250, 'an expired session still names its wallet')
    assert.equal(created(await f.credit('win-e', 'round-e', 80, 'true', { betId: 'before-expiry' }, f.token)).balance, 330)
    assert.equal(created(await f.credit('win-e2', 'round-e', 0, 'true', {}, undefined)).balance, 330, 'a deposit needs no session')

    // Another player's session never acts for this player.
    const other = await f.makePlayer('REGULAR')
    const otherToken = randomUUID()
    await tx.insert(t.userCasinoSessions).values({ tenant: f.tenant, userId: other.id, token: otherToken, providerKey: 'qtechcasino', walletType: 'cash', expiresAt: new Date(Date.now() + 3600000) })
    refused(await f.debit('cross', 'round-cross', 10, {}, otherToken), 'INVALID_TOKEN', 400)
    refused(await f.credit('cross-win', 'round-e', 10, 'true', {}, otherToken), 'REQUEST_DECLINED', 400)
    // A GMAG session token is not a QTech one.
    const gmagToken = randomUUID()
    await tx.insert(t.userCasinoSessions).values({ tenant: f.tenant, userId: f.player.id, token: gmagToken, providerKey: 'gmagcasino', walletType: 'cash', expiresAt: new Date(Date.now() + 3600000) })
    refused(await f.debit('gmag-token', 'round-g', 10, {}, gmagToken), 'INVALID_TOKEN', 400)
    refused(await f.debit('no-game', 'round-ng', 10, { gameId: 'not-a-qtech-game' }, randomUUID()), 'INVALID_TOKEN', 400)
    mock.restoreAll()
  })
})

test('a withdrawal for a game outside the QTech catalogue is declined', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    refused(await f.debit('no-game', 'round-ng', 10, { gameId: 'not-a-qtech-game' }), 'REQUEST_DECLINED', 400)
    assert.equal(Number((await f.wallet()).cash), 10000)
    mock.restoreAll()
  })
})

for (const type of ['REGULAR', 'WHITELABEL_CREDIT', 'AGENT_CREDIT']) {
  test(`${type}: rewards pay cash once per txnId, even to a blocked player`, async () => {
    await rollback(db, async (tx) => {
      const f = await setup(tx, type, 'bonus')
      await f.flags(f.player.id, { status: 'suspended', casinoBetAllowed: false })
      const reward = () => qt.handleQtechRewards({ rewardType: 'TOURNAMENT_REWARD', rewardTitle: 'Cup', txnId: 'reward-' + f.player.id, playerId: f.playerId, amount: 75.25, currency: 'INR' } as any)
      const first = created(await reward())
      assert.deepEqual(first, { balance: 10075.25, currency: 'INR', referenceId: 'reward-' + f.player.id })
      assert.deepEqual(created(await reward()), first, 'a redelivered reward pays nothing')
      const w = await f.wallet()
      assert.equal(Number(w.cash), 10075.25); assert.equal(Number(w.bonus), 10000)
      const receipts = await tx.select().from(t.casinoCallbackIdempotency).where(eq(t.casinoCallbackIdempotency.transId, 'reward-' + f.player.id))
      assert.equal(receipts.length, 1); assert.equal(receipts[0].providerKey, 'qtechcasino'); assert.equal(receipts[0].operation, 'reward')
      refused(await qt.handleQtechRewards({ rewardType: 'T', rewardTitle: 'Cup', txnId: 'zero', playerId: f.playerId, amount: 0, currency: 'INR' } as any), 'REQUEST_DECLINED', 400)
      refused(await qt.handleQtechRewards({ rewardType: 'T', rewardTitle: 'Cup', txnId: 'nobody', playerId: '0', amount: 5, currency: 'INR' } as any), 'REQUEST_DECLINED', 400)
      mock.restoreAll()
    })
  })
}

test('instant-OTP bonus: the emptying stake completes the award and only the profit reaches cash', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'bonus')
    await tx.update(t.wallets).set({ bonus: '100' }).where(eq(t.wallets.userId, f.player.id))
    const [campaign] = await tx.insert(t.bonusCampaigns).values({ tenant: f.tenant, name: 'OTP QA', type: 'signup', domain: 'casino', status: 'active', distributionType: 'instant_otp' }).returning()
    const [award] = await tx.insert(t.bonusAwards).values({ campaignId: campaign.id, userId: f.player.id, type: 'signup', domain: 'casino', status: 'active', amount: '100', distributionType: 'instant_otp' }).returning()
    created(await f.debit('otp', 'round-otp', 100))
    assert.equal((await f.bet('otp')).bonusAwardId, award.id)
    assert.equal((await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, award.id)))[0].status, 'completed')
    created(await f.credit('otp-win', 'round-otp', 250, 'true', { betId: 'otp' }))
    const w = await f.wallet()
    assert.equal(Number(w.bonus), 0); assert.equal(Number(w.cash), 10150)
    mock.restoreAll()
  })
})
