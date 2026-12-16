import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../tmp/domain-visibility-integration-fixtures.js'

// PGA wallet handlers (guide §4, checklist §9) against the isolated QA database; every test runs
// in a transaction that is rolled back. Bodies go through the real callback schemas first, so the
// amounts are PGA's decimal strings. Credit players' chips are wallet cash (GW rule).
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const pga = await import('./pgaCasinoService.js')
const schemas = await import('./pgaCallbackSchemas.js')
// Referral settlement calls go out over HTTP after commit; nothing here may reach a running admin backend.
delete process.env.ADMIN_BASE_URL
// A refused stake from a blocked player blocks them at PGA after commit: fake keys, so nothing reaches the real site.
Object.assign(process.env, { PGA_API_BASE_URL: 'https://pga.invalid/v1', PGA_SITE_ID: 'site-wallet-qa', PGA_API_KEY: 'st_wallet_qa', PGA_API_SECRET: 'wallet-qa-secret' })
test.before(() => guard(pool)); test.after(() => pool.end()); test.afterEach(() => mock.restoreAll())

type Funding = 'cash' | 'bonus' | 'referralBonus'
const kinds: Array<{ name: string; type: string; funding: Funding }> = [
  { name: 'cash player', type: 'REGULAR', funding: 'cash' },
  { name: 'bonus-wallet player', type: 'REGULAR', funding: 'bonus' },
  { name: 'referral-bonus player', type: 'REGULAR', funding: 'referralBonus' },
  { name: 'agent credit player on a bonus session', type: 'AGENT_CREDIT', funding: 'bonus' },
]
const isCredit = (type: string) => type === 'AGENT_CREDIT' || type === 'WHITELABEL_CREDIT'
const amount = (n: number) => n.toFixed(2)
let seq = 0
const ulid = () => `01PGA${String(++seq).padStart(6, '0')}${randomUUID().replace(/-/g, '').slice(0, 15).toUpperCase()}`

async function setup(tx: any, type = 'REGULAR', funding: Funding = 'cash', opts: { session?: boolean } = {}) {
  const f = await fixture(tx)
  const owner = type === 'AGENT_CREDIT' ? await f.agent('CREDIT') : undefined
  const player = await f.player(type, owner)
  await tx.update(t.wallets).set({ cash: '10000', bonus: '10000', referralBonus: '10000', referralBalance: '0', exposure: '0' }).where(eq(t.wallets.userId, player.id))
  const [api] = await tx.insert(t.casinoApiProviders).values({ key: 'pgacasino', name: 'Isolated PGA QA' }).onConflictDoUpdate({ target: t.casinoApiProviders.key, set: { name: 'Isolated PGA QA' } }).returning()
  const code = 'qa_' + randomUUID().slice(0, 12), [vendor] = await tx.insert(t.casinoVendors).values({ name: 'PGA QA vendor', slug: 'pga-' + code }).returning()
  const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: api.id, vendorId: vendor.id, mainCategory: 'slots', externalId: 'pga_' + code, slug: code, name: 'PGA QA game' }).returning()
  const sessionId = 'sess-' + randomUUID()
  if (opts.session !== false) {
    await tx.insert(t.pgaSessions).values({ tenant: f.tenant, userId: player.id, launchRef: randomUUID(), sessionId, walletType: funding, gameId: game.id, gameCode: code })
  }
  routeDbToTransaction(mock, db, tx)
  const playerId = String(player.id)
  const spent: Funding = isCredit(type) ? 'cash' : funding
  const wallet = async () => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, player.id)))[0]
  const bets = async () => tx.select().from(t.casinoBets).where(eq(t.casinoBets.userId, player.id))
  const round = async (roundId: string) => (await bets()).find((b: any) => b.gameRoundId === roundId)
  const ledger = async () => tx.select().from(t.pgaTransactions).where(eq(t.pgaTransactions.playerId, playerId))
  const transaction = (txId: string, body: Record<string, unknown>) =>
    pga.handlePgaTransaction(schemas.pgaTransactionSchema.parse({
      txId, traceId: 'trace-' + txId, attempt: 1, siteId: 'site-qa', sessionId, playerId, providerId: 'qa', gameCode: code,
      gameType: 'slots', roundId: null, roundClosed: false, roundType: 'NORMAL', currency: 'INR', transactionTime: '2026-12-05T10:00:00.000Z',
      ...body,
    }))
  const debit = (txId: string, roundId: string | null, n: number, extra: Record<string, unknown> = {}) =>
    transaction(txId, { roundId, debit: { amount: amount(n), kind: 'BET' }, ...extra })
  const credit = (txId: string, roundId: string | null, n: number, closed = true, extra: Record<string, unknown> = {}) =>
    transaction(txId, { roundId, roundClosed: closed, credit: { amount: amount(n), kind: 'WIN' }, ...extra })
  const reverse = (txId: string, refTxId: string, extra: Record<string, unknown> = {}) =>
    pga.handlePgaRollback(schemas.pgaRollbackSchema.parse({
      txId, refTxId, traceId: 'trace-' + txId, attempt: 1, siteId: 'site-qa', playerId, providerId: 'qa', currency: 'INR',
      reason: 'PROVIDER_CANCEL', transactionTime: '2026-12-05T10:05:00.000Z', ...extra,
    }))
  const balance = (extra: Record<string, unknown> = {}) =>
    pga.handlePgaBalance(schemas.pgaBalanceSchema.parse({ traceId: 't', attempt: 1, siteId: 'site-qa', playerId, currency: 'INR', sessionId, gameCode: code, ...extra }))
  return { ...f, player, playerId, game, code, sessionId, spent, wallet, bets, round, ledger, transaction, debit, credit, reverse, balance }
}

function ok(response: any, expected?: number) {
  assert.equal(response.code, 'OK', JSON.stringify(response))
  assert.deepEqual(Object.keys(response).sort(), ['balance', 'code', 'currency'], JSON.stringify(response))
  assert.equal(response.currency, 'INR')
  assert.match(response.balance, /^-?\d+\.\d{2}$/, 'balance is a 2-decimal string')
  if (expected !== undefined) assert.equal(response.balance, amount(expected), JSON.stringify(response))
  return response
}
function refused(response: any, code: string) {
  assert.equal(response.code, code, JSON.stringify(response))
  assert.equal(typeof response.message, 'string')
  return response
}

for (const kind of kinds) {
  test(`${kind.name}: bet, win, atomic bet+win, close-only, rollbacks and replays reconcile exactly`, async () => {
    await rollback(db, async (tx) => {
      const f = await setup(tx, kind.type, kind.funding)
      const referral = f.spent === 'referralBonus'
      ok(await f.balance(), 10000)

      // §9 case 4 + 7: a debit, then the same txId again replays the first answer and takes nothing.
      const d1 = ok(await f.debit('d1', 'r1', 100), 9900)
      assert.deepEqual(await f.debit('d1', 'r1', 100), d1)
      assert.equal(Number((await f.wallet())[f.spent]), 9900)
      assert.equal((await f.round('r1')).status, 'active')

      // Case 5: the win settles the round. A referral-bonus round passes only the profit through.
      ok(await f.credit('c1', 'r1', 250), referral ? 9900 : 10150)
      const r1 = await f.round('r1')
      assert.equal(r1.status, 'won'); assert.equal(Number(r1.stake), 100); assert.equal(Number(r1.payout), 250); assert.equal(Number(r1.netAmount), 150)
      assert.equal(r1.resultTransactionId, 'c1'); assert.equal(r1.walletType, f.spent); assert.equal(r1.providerId, f.game.apiProviderId)
      if (referral) assert.equal(Number((await f.wallet()).referralBalance), 150)

      // Case 6: debit and credit in one call are one booking.
      ok(await f.transaction('dc2', { roundId: 'r2', roundClosed: true, debit: { amount: '50.00', kind: 'BET' }, credit: { amount: '20.00', kind: 'WIN' } }), referral ? 9850 : 10120)
      const r2 = await f.round('r2')
      // GW's rule on every provider: any payout is 'won'; the net carries the loss.
      assert.equal(r2.status, 'won'); assert.equal(Number(r2.stake), 50); assert.equal(Number(r2.payout), 20); assert.equal(Number(r2.netAmount), -30)

      // Case 2b / 17: neither item moves nothing, closed or not.
      const quiet = await f.wallet()
      ok(await f.transaction('close-r2', { roundId: 'r2', roundClosed: true }), referral ? 9850 : 10120)
      ok(await f.transaction('tick', { roundId: 'r9', roundClosed: false, stats: { validBet: '0.00', validWin: '0.00' } }))
      assert.deepEqual(await f.wallet(), quiet)
      assert.equal(await f.round('r9'), undefined, 'a stats tick with no money opens no bet row')

      // Case 10 + 11: a rolled-back bet comes back once; a resend and a second rollback id change nothing.
      ok(await f.debit('d3', 'r3', 70), referral ? 9780 : 10050)
      const back = ok(await f.reverse('rb3', 'd3'), referral ? 9850 : 10120)
      assert.deepEqual(await f.reverse('rb3', 'd3'), back)
      ok(await f.reverse('rb3-again', 'd3'), referral ? 9850 : 10120)
      const r3 = await f.round('r3')
      assert.equal(r3.status, 'void'); assert.equal(r3.rollbackTransactionId, 'rb3')

      // Rolling back a paid win takes it back and re-settles the round on what is left.
      ok(await f.reverse('rbc1', 'c1'), referral ? 9850 : 9870)
      const r1b = await f.round('r1')
      assert.equal(r1b.status, 'lost'); assert.equal(Number(r1b.payout), 0); assert.equal(Number(r1b.netAmount), -100)
      const after = await f.wallet()
      if (referral) {
        assert.equal(Number(after.referralBalance), 0, 'the profit passed through is taken back')
      }
      for (const other of (['cash', 'bonus', 'referralBonus'] as const).filter((w) => w !== f.spent)) assert.equal(Number(after[other]), 10000, other)

      // Every callback left one receipt; the rolled-back originals name their rollback.
      const rows = await f.ledger()
      assert.equal(rows.filter((r: any) => r.operation === 'transaction').length, 6, 'd1 c1 dc2 close-r2 tick d3: one receipt each, replays add none')
      assert.equal(rows.filter((r: any) => r.operation === 'rollback').length, 3)
      const byTx = new Map(rows.filter((r: any) => r.operation === 'transaction').map((r: any) => [r.txId, r]))
      assert.equal((byTx.get('d3') as any).rolledBackBy, 'rb3'); assert.equal((byTx.get('c1') as any).rolledBackBy, 'rbc1')
      assert.equal((byTx.get('d1') as any).rolledBackBy, null)
      if (isCredit(kind.type)) {
        const lines = await tx.select().from(t.walletLedger).where(eq(t.walletLedger.userId, f.player.id))
        assert.ok(lines.length > 0 && lines.every((l: any) => l.walletType === 'cash'), 'credit players move cash only')
      }
      mock.restoreAll()
    })
  })
}

test('case 8 + 9: a refused debit is replayed as the same refusal, even after the player can afford it', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const first = refused(await f.debit('big', 'rf', 20000), 'INSUFFICIENT_FUNDS')
    assert.equal(first.balance, '10000.00')
    await tx.update(t.wallets).set({ cash: '50000' }).where(eq(t.wallets.userId, f.player.id))
    assert.deepEqual(await f.debit('big', 'rf', 20000), first, 'verbatim, balance as it was then')
    assert.equal(Number((await f.wallet()).cash), 50000)
    assert.equal(await f.round('rf'), undefined, 'a refused stake opens no bet row')
    ok(await f.debit('big-2', 'rf', 20000), 30000)
    // A rollback of the refused debit has nothing to reverse.
    ok(await f.reverse('rb-big', 'big'), 30000)
    // Sports exposure is not spendable.
    await tx.update(t.wallets).set({ cash: '1000', exposure: '900' }).where(eq(t.wallets.userId, f.player.id))
    refused(await f.debit('over-exposure', 'rx', 101), 'INSUFFICIENT_FUNDS')
    ok(await f.debit('within', 'rx', 100), 0)
    mock.restoreAll()
  })
})

test('case 14 + 15: a blocked player cannot stake, but a payout for an open round is still paid', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const sent: Array<{ url: string; body: any }> = []
    mock.method(globalThis, 'fetch', async (url: string, init: any) => {
      sent.push({ url: String(url), body: JSON.parse(init.body) })
      return new Response(JSON.stringify({ code: 'OK', status: 'BLOCKED', terminatedSessions: 1 }), { status: 200 })
    })
    ok(await f.debit('open', 'ro', 100), 9900)
    assert.equal(sent.length, 0, 'a stake GW allows tells PGA nothing')
    await f.flags(f.player.id, { casinoBetAllowed: false })
    refused(await f.debit('blocked', 'rb', 10), 'SESSION_EXPIRED')
    // Case 15: after the commit, PGA is told the player is blocked, so the open game ends there.
    for (let i = 0; i < 100 && sent.length === 0; i++) await new Promise((r) => setTimeout(r, 20))
    assert.equal(sent.length, 1)
    assert.equal(sent[0].url, 'https://pga.invalid/v1/players/status')
    assert.deepEqual(sent[0].body, { siteId: 'site-wallet-qa', playerId: f.playerId, status: 'BLOCKED' })
    refused(await f.debit('blocked-again', 'rb', 10), 'SESSION_EXPIRED')
    await new Promise((r) => setTimeout(r, 100))
    assert.equal(sent.length, 1, 'at most one call a minute per player')
    ok(await f.credit('late-win', 'ro', 300), 10200)
    assert.equal((await f.round('ro')).status, 'won')
    ok(await f.balance(), 10200)
    // A zero-amount credit (a losing close) is still a success.
    ok(await f.credit('zero', 'ro2', 0), 10200)
    mock.restoreAll()
  })
})

test('case 12 + unknown player: an unknown refTxId is OK; an unknown player is PLAYER_NOT_FOUND, replayed verbatim', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    ok(await f.reverse('rb-ghost', 'never-sent'), 10000)
    const ghost = (txId: string) => pga.handlePgaTransaction(schemas.pgaTransactionSchema.parse({
      txId, playerId: '2147000000', currency: 'INR', roundId: 'g', roundClosed: false, debit: { amount: '1.00', kind: 'BET' },
    }))
    const first = refused(await ghost('ghost-1'), 'PLAYER_NOT_FOUND')
    assert.deepEqual(await ghost('ghost-1'), first)
    refused(await pga.handlePgaBalance(schemas.pgaBalanceSchema.parse({ playerId: 'not-a-number', currency: 'INR' })), 'PLAYER_NOT_FOUND')
    refused(await f.balance({ currency: 'USD' }), 'VALIDATION_ERROR')
    refused(await f.debit('usd', 'ru', 10, { currency: 'USD' }), 'VALIDATION_ERROR')
    assert.equal(Number((await f.wallet()).cash), 10000)
    mock.restoreAll()
  })
})

test('case 13: rolling back a payout the player already spent drives the balance negative and answers OK', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    ok(await f.debit('s', 'rs', 100), 9900)
    ok(await f.credit('w', 'rs', 5000), 14900)
    await tx.update(t.wallets).set({ cash: '0' }).where(eq(t.wallets.userId, f.player.id))
    ok(await f.reverse('rb-w', 'w'), -5000)
    assert.equal(Number((await f.wallet()).cash), -5000)
    const rs = await f.round('rs')
    assert.equal(rs.status, 'lost'); assert.equal(Number(rs.payout), 0)
    // Under water, a new stake is refused and a credit still lands.
    refused(await f.debit('s2', 'rs2', 1), 'INSUFFICIENT_FUNDS')
    ok(await f.credit('topup-win', null, 5100, true, { credit: { amount: '5100.00', kind: 'ADJUSTMENT' } }), 100)
    mock.restoreAll()
  })
})

test('a combined bet+win rolls back as one; a voided round that gets new money reopens', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    ok(await f.transaction('dc', { roundId: 'rv', roundClosed: true, debit: { amount: '50.00', kind: 'BET' }, credit: { amount: '20.00', kind: 'WIN' } }), 9970)
    ok(await f.reverse('rb-dc', 'dc'), 10000)
    assert.equal((await f.round('rv')).status, 'void')
    ok(await f.debit('again', 'rv', 10), 9990)
    const reopened = await f.round('rv')
    assert.equal(reopened.status, 'active'); assert.equal(Number(reopened.stake), 10); assert.equal(reopened.payout, null)
    ok(await f.credit('again-win', 'rv', 15), 10005)
    const settled = await f.round('rv')
    assert.equal(settled.status, 'won'); assert.equal(Number(settled.netAmount), 5)
    mock.restoreAll()
  })
})

test('§6.2 bet rows are valid turnover (stats), the money is in metadata; money without a round moves cash with no bet row', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    ok(await f.debit('sb', 'rs', 100, { stats: { validBet: '80.00', validWin: '0.00' } }), 9900)
    ok(await f.credit('sw', 'rs', 30, true, { stats: { validBet: '0.00', validWin: '30.00' } }), 9930)
    const rs = await f.round('rs')
    assert.equal(Number(rs.stake), 80, 'stake is the valid bet'); assert.equal(Number(rs.payout), 30); assert.equal(Number(rs.netAmount), -50)
    assert.equal((rs.metadata as any).pgaDebitCents, 10000); assert.equal((rs.metadata as any).pgaCreditCents, 3000)
    // §4.2 rule 2: a round-close notification carries stats "0" (no decimals) and adds no turnover.
    ok(await f.transaction('close-rs', { roundId: 'rs', roundClosed: true, stats: { validBet: '0', validWin: '0' } }), 9930)
    assert.equal(Number((await f.round('rs')).stake), 80)

    const before = (await f.bets()).length
    ok(await f.transaction('tip', { roundId: null, debit: { amount: '5.00', kind: 'TIP' } }), 9925)
    // §4.2 promotional credit: no roundId, stats "0"; its revocation is an opposite-direction debit (§3.10).
    ok(await f.transaction('promo', { roundId: null, credit: { amount: '10.00', kind: 'BONUS' }, stats: { validBet: '0', validWin: '0' } }), 9935)
    ok(await f.transaction('promo-revoke', { roundId: null, refTxId: 'promo', debit: { amount: '10.00', kind: 'BONUS' }, stats: { validBet: '0', validWin: '0' } }), 9925)
    assert.equal((await f.bets()).length, before, 'no bet rows for non-settlement money')
    ok(await f.reverse('rb-tip', 'tip'), 9930)
    const promo = (await f.ledger()).find((r: any) => r.txId === 'promo')
    assert.deepEqual(promo.moves, [{ wallet: 'cash', cents: 1000 }])
    assert.equal(promo.creditKind, 'BONUS')
    mock.restoreAll()
  })
})

test('a referral-bonus round pays its profit through once across several credits', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'referralBonus')
    ok(await f.debit('m', 'rm', 10), 9990)
    ok(await f.credit('m1', 'rm', 6, false), 9990)
    assert.equal(Number((await f.wallet()).referralBalance), 0, 'no profit yet')
    ok(await f.credit('m2', 'rm', 9, true), 9990)
    assert.equal(Number((await f.wallet()).referralBalance), 5, 'profit 15 - 10 passed through once')
    const rm = await f.round('rm')
    assert.equal(rm.status, 'won'); assert.equal(Number(rm.payout), 15); assert.equal(Number(rm.netAmount), 5)
    mock.restoreAll()
  })
})

test('game rules: an unlisted gameCode falls back to the launched game; min stake and betting-off refuse', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    ok(await f.debit('lobby', 'rl', 10, { gameCode: 'not_listed_here' }), 9990)
    assert.equal((await f.round('rl')).gameId, f.game.id)
    await tx.insert(t.casinoGameBetSettings).values({ tenantId: f.tenant, gameId: f.game.id, minStake: '20' })
    refused(await f.debit('small', 'rmin', 5), 'BET_LIMIT_EXCEEDED')
    ok(await f.debit('enough', 'rmin2', 20), 9970)
    await tx.update(t.casinoGameBetSettings).set({ betEnabled: false }).where(eq(t.casinoGameBetSettings.gameId, f.game.id))
    refused(await f.debit('off', 'roff', 20), 'BET_LIMIT_EXCEEDED')
    // A payout is never refused by game rules.
    ok(await f.credit('paid', 'rmin2', 40), 10010)
    mock.restoreAll()
  })
})

test('no launch session and an unlisted game: the stake is refused, a credit is still paid to cash', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'cash', { session: false })
    refused(await f.debit('nogame', 'rn', 10, { gameCode: 'unknown_game' }), 'VALIDATION_ERROR')
    ok(await f.credit('orphan-win', 'rn', 25, true, { gameCode: 'unknown_game' }), 10025)
    assert.equal((await f.bets()).length, 0)
    ok(await f.reverse('rb-orphan', 'orphan-win'), 10000)
    mock.restoreAll()
  })
})

test('§6.2 fishing arena: TRANSFER_IN / TRANSFER_OUT move money, only the stats are turnover', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const zero = { validBet: '0', validWin: '0' }
    ok(await f.transaction('enter', { roundId: 'arena', debit: { amount: '1000.00', kind: 'TRANSFER_IN' }, stats: zero }), 9000)
    assert.equal(Number((await f.round('arena')).stake), 0, 'moving money into the arena is not a bet')
    ok(await f.transaction('tick-1', { roundId: 'arena', stats: { validBet: '200.00', validWin: '50.00' } }), 9000)
    ok(await f.transaction('tick-2', { roundId: 'arena', stats: { validBet: '100.00', validWin: '50.00' } }), 9000)
    ok(await f.transaction('leave', { roundId: 'arena', roundClosed: true, credit: { amount: '800.00', kind: 'TRANSFER_OUT' }, stats: zero }), 9800)
    const arena = await f.round('arena')
    assert.equal(arena.status, 'won'); assert.equal(Number(arena.stake), 300, 'turnover 300, not the 1000 moved in')
    assert.equal(Number(arena.payout), 100); assert.equal(Number(arena.netAmount), -200, 'the same loss as the money: 1000 in, 800 out')
    mock.restoreAll()
  })
})

test('money without a round is cash on a bonus session too: a transfer cannot turn bonus into cash', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'bonus')
    ok(await f.transaction('out', { roundId: null, debit: { amount: '100.00', kind: 'TRANSFER_IN' } }), 9900)
    ok(await f.transaction('in', { roundId: null, credit: { amount: '100.00', kind: 'TRANSFER_OUT' } }), 10000)
    const w = await f.wallet()
    assert.equal(Number(w.bonus), 10000, 'the bonus wallet is untouched'); assert.equal(Number(w.cash), 10000)
    ok(await f.reverse('rb-out', 'out'), 10100)
    assert.equal(Number((await f.wallet()).bonus), 10000)
    // A round still plays from the session's bonus wallet.
    ok(await f.debit('rd', 'rr', 10), 9990)
    assert.equal(Number((await f.wallet()).bonus), 9990)
    mock.restoreAll()
  })
})

test('a 0.00 debit (free spin) passes no gate: a free round granted before a block still plays out and pays', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    const sent: string[] = []
    mock.method(globalThis, 'fetch', async (_url: string, init: any) => {
      sent.push(JSON.parse(init.body).status)
      return new Response(JSON.stringify({ code: 'OK', status: 'BLOCKED', terminatedSessions: 0 }), { status: 200 })
    })
    await f.flags(f.player.id, { casinoBetAllowed: false })
    refused(await f.debit('paid-spin', 'rp', 1), 'SESSION_EXPIRED')
    ok(await f.transaction('free', { roundId: 'rfs', roundType: 'FREESPIN', roundClosed: true, debit: { amount: '0.00', kind: 'BET' }, credit: { amount: '50.00', kind: 'WIN' } }), 10050)
    const rfs = await f.round('rfs')
    assert.equal(rfs.status, 'won'); assert.equal(Number(rfs.stake), 0); assert.equal(Number(rfs.payout), 50)
    for (let i = 0; i < 100 && sent.length === 0; i++) await new Promise((r) => setTimeout(r, 20))
    assert.deepEqual(sent, ['BLOCKED'], 'only the refused paid spin blocks; the free spin is not refused')
    mock.restoreAll()
  })
})

test('a rollback that arrives before its transaction: the late transaction books nothing and is refused for good', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx)
    ok(await f.reverse('rb-early', 'late-bet'), 10000)
    const late = refused(await f.debit('late-bet', 'rl', 100), 'NON_RETRYABLE_ERROR')
    assert.deepEqual(await f.debit('late-bet', 'rl', 100), late, 'replayed')
    assert.equal(Number((await f.wallet()).cash), 10000)
    assert.equal(await f.round('rl'), undefined)
    ok(await f.reverse('rb-early-2', 'late-bet'), 10000)
    const rows = await f.ledger()
    assert.equal(rows.find((r: any) => r.operation === 'transaction' && r.txId === 'late-bet').rolledBackBy, 'rb-early')
    mock.restoreAll()
  })
})

test('a referral-bonus round re-trues its profit on every rollback: partial rollbacks never over- or under-pay', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'referralBonus')
    const paid = async () => Number((await f.wallet()).referralBalance)
    ok(await f.debit('d', 'rp', 10), 9990)
    ok(await f.credit('c1', 'rp', 30, false), 9990)
    ok(await f.credit('c2', 'rp', 20, true), 9990)
    assert.equal(await paid(), 40, 'profit 50 - 10')
    ok(await f.reverse('rb-c1', 'c1'), 9990)
    assert.equal(await paid(), 10, 'profit is now 20 - 10')
    ok(await f.reverse('rb-d', 'd'), 10000)
    assert.equal(await paid(), 20, 'with the stake back, the whole 20 is profit')
    ok(await f.reverse('rb-c2', 'c2'), 10000)
    assert.equal(await paid(), 0)
    assert.equal((await f.round('rp')).status, 'void')
    // A later stake in a round that already paid profit takes the excess back (no double profit).
    ok(await f.debit('g1', 'rg', 100), 9900)
    ok(await f.credit('g2', 'rg', 300, false), 9900)
    assert.equal(await paid(), 200)
    ok(await f.debit('g3', 'rg', 300), 9600)
    assert.equal(await paid(), 0, 'credits 300 - stakes 400: no profit')
    ok(await f.credit('g4', 'rg', 600, true), 9600)
    assert.equal(await paid(), 500, 'credits 900 - stakes 400')
    mock.restoreAll()
  })
})

test('instant-OTP bonus: profit to cash out of whitelabel credit; a rollback takes it back and gives the credit back', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'bonus')
    await tx.update(t.wallets).set({ bonus: '100' }).where(eq(t.wallets.userId, f.player.id))
    const [campaign] = await tx.insert(t.bonusCampaigns).values({ tenant: f.tenant, name: 'OTP QA', type: 'signup', domain: 'casino', status: 'active', distributionType: 'instant_otp' }).returning()
    const [award] = await tx.insert(t.bonusAwards).values({ campaignId: campaign.id, userId: f.player.id, type: 'signup', domain: 'casino', status: 'active', amount: '100', distributionType: 'instant_otp' }).returning()
    const creditUsed = async () => Number((await tx.select().from(t.whitelabels).where(eq(t.whitelabels.id, f.tenant)))[0].creditUsed ?? 0)
    const used0 = await creditUsed()
    ok(await f.debit('otp', 'ro', 100), 0)
    assert.equal((await f.round('ro')).bonusAwardId, award.id)
    assert.equal((await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, award.id)))[0].status, 'completed')
    ok(await f.credit('otp-w1', 'ro', 150, false), 0)
    ok(await f.credit('otp-w2', 'ro', 100, true), 0)
    assert.equal(Number((await f.wallet()).cash), 10150, 'profit 250 - 100 to cash')
    assert.equal(await creditUsed(), used0 + 150)
    ok(await f.reverse('rb-otp-w1', 'otp-w1'), 0)
    assert.equal(Number((await f.wallet()).cash), 10000, 'profit is now 100 - 100 = 0')
    assert.equal(await creditUsed(), used0, 'the whitelabel credit comes back with it')
    // GW rule: the OTP stake is not returned; it stays in the round.
    ok(await f.reverse('rb-otp', 'otp'), 0)
    const ro = await f.round('ro')
    assert.equal(Number((await f.wallet()).bonus), 0); assert.equal((ro.metadata as any).pgaDebitCents, 10000, 'the kept stake stays in the round money')
    assert.equal(Number((await f.wallet()).cash), 10000, 'still no profit')
    mock.restoreAll()
  })
})

test('wagering and referral follow a settled round: a late change books only the difference, each referral settlement under its own tag', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'bonus')
    const m = async () => (await f.round('rw')).metadata as any
    ok(await f.debit('w1', 'rw', 100, { stats: { validBet: '90.00', validWin: '0.00' } }), 9900)
    assert.equal((await m()).pgaWageredCents ?? 0, 0, 'not counted while open')
    ok(await f.credit('w2', 'rw', 30, true), 9930)
    const id = (await f.round('rw')).id
    let meta = await m()
    assert.equal(meta.pgaWageredCents, 9000); assert.equal(meta.pgaReferralNetCents, -6000); assert.equal(meta.pgaReferralTag, id)
    ok(await f.credit('w3', 'rw', 50, true), 9980)
    meta = await m()
    assert.equal(meta.pgaWageredCents, 9000, 'no new stake, no new wagering'); assert.equal(meta.pgaReferralNetCents, -1000); assert.equal(meta.pgaReferralTag, `${id}:2`)
    ok(await f.debit('w4', 'rw', 20), 9960)
    meta = await m()
    assert.equal(meta.pgaWageredCents, 11000, 'a late stake adds only itself'); assert.equal(meta.pgaReferralNetCents, -3000); assert.equal(meta.pgaReferralTag, `${id}:3`)
    ok(await f.reverse('rb-w2', 'w2'), 9930)
    ok(await f.reverse('rb-w3', 'w3'), 9880)
    meta = await m()
    assert.equal(meta.pgaReferralNetCents, -11000); assert.equal(meta.pgaReferralTag, `${id}:5`)
    assert.equal(meta.pgaWageredCents, 11000, 'a rollback never counts wagering twice')
    const rw = await f.round('rw')
    assert.equal(rw.status, 'lost'); assert.equal(Number(rw.stake), 110, 'valid bet 90 + 20'); assert.equal(Number(rw.payout), 0)
    mock.restoreAll()
  })
})

test('settledAt is PGA\'s transactionTime (never a future one) and follows late money; a credit player books no referral', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'AGENT_CREDIT', 'cash')
    ok(await f.debit('s1', 'rt', 10))
    ok(await f.credit('s2', 'rt', 0, true, { transactionTime: '2026-01-02T03:04:05.000Z' }))
    const rt = await f.round('rt')
    assert.equal(rt.settledAt.toISOString(), '2026-01-02T03:04:05.000Z')
    assert.equal((rt.metadata as any).pgaReferralTag ?? null, null)
    // §3.5: a late payout after the close settles the round again at that moment.
    ok(await f.credit('s2b', 'rt', 5, true, { transactionTime: '2026-01-02T05:00:00.000Z' }))
    assert.equal((await f.round('rt')).settledAt.toISOString(), '2026-01-02T05:00:00.000Z')
    ok(await f.transaction('s2c', { roundId: 'rt', roundClosed: true, transactionTime: '2026-01-03T00:00:00.000Z' }))
    assert.equal((await f.round('rt')).settledAt.toISOString(), '2026-01-02T05:00:00.000Z', 'a repeated close with no money does not move it')
    const t0 = Date.now()
    ok(await f.debit('s3', 'rt2', 10))
    ok(await f.credit('s4', 'rt2', 0, true, { transactionTime: '2999-01-01T00:00:00.000Z' }))
    const rt2 = await f.round('rt2')
    assert.ok(rt2.settledAt.getTime() >= t0 - 1000 && rt2.settledAt.getTime() <= Date.now() + 1000, 'a future time is replaced by now')
    mock.restoreAll()
  })
})

test('without a sessionId, a callback finds the launch of the same game before the latest launch', async () => {
  await rollback(db, async (tx) => {
    const f = await setup(tx, 'REGULAR', 'bonus')
    await tx.update(t.wallets).set({ bonus: '700', cash: '300' }).where(eq(t.wallets.userId, f.player.id))
    // A later launch of another game, from cash.
    await tx.insert(t.pgaSessions).values({ tenant: f.tenant, userId: f.player.id, launchRef: randomUUID(), sessionId: null, walletType: 'cash', gameId: f.game.id, gameCode: 'other_game', createdAt: new Date(Date.now() + 60_000) })
    ok(await f.balance({ sessionId: null }), 700)
    ok(await f.balance({ sessionId: null, gameCode: 'other_game' }), 300)
    ok(await f.balance({ sessionId: null, gameCode: 'never_launched' }), 300)
    mock.restoreAll()
  })
})

test('referral calls after commit, in order: a changed loss reverses the last tag, then settles the new loss under the next', async () => {
  await rollback(db, async (tx) => {
    const saved = { url: process.env.ADMIN_BASE_URL, key: process.env.INTERNAL_API_KEY }
    Object.assign(process.env, { ADMIN_BASE_URL: 'http://referral.invalid', INTERNAL_API_KEY: 'qa-internal' })
    try {
      const f = await setup(tx)
      const calls: Array<{ path: string; betId: string; netRevenue?: number }> = []
      mock.method(globalThis, 'fetch', async (url: string, init: any) => {
        const body = JSON.parse(init.body)
        calls.push({ path: new URL(url).pathname.split('/').pop()!, betId: body.betId, ...(body.netRevenue !== undefined ? { netRevenue: body.netRevenue } : {}) })
        return new Response('{"success":true}', { status: 200 })
      })
      const settle = async (n: number) => {
        for (let i = 0; i < 100 && calls.length < n; i++) await new Promise((r) => setTimeout(r, 10))
        assert.equal(calls.length, n, JSON.stringify(calls))
      }
      ok(await f.debit('x1', 'rx', 100), 9900)
      ok(await f.credit('x2', 'rx', 30, true), 9930)
      await settle(1)
      const id = (await f.round('rx')).id
      ok(await f.credit('x3', 'rx', 50, true), 9980)
      await settle(3)
      ok(await f.reverse('rb-x1', 'x1'), 10080)
      await settle(4)
      assert.deepEqual(calls, [
        { path: 'process-bet-settlement', betId: id, netRevenue: -70 },
        { path: 'process-bet-settlement-reversal', betId: id },
        { path: 'process-bet-settlement', betId: `${id}:2`, netRevenue: -20 },
        { path: 'process-bet-settlement-reversal', betId: `${id}:2` },
      ], 'a won round (stake back, 80 paid) has no loss to share')
    } finally {
      Object.assign(process.env, { ADMIN_BASE_URL: saved.url, INTERNAL_API_KEY: saved.key })
      if (saved.url === undefined) delete process.env.ADMIN_BASE_URL
      if (saved.key === undefined) delete process.env.INTERNAL_API_KEY
      mock.restoreAll()
    }
  })
})
