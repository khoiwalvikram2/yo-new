/**
 * A Roll Over card with Wagering 0 releases on activation (owner, 2026-12-12: "Activate pe turant release").
 *
 * The admin allows Wagering 0 for Roll Over. Such a card has no wagering to do, so activating it (player or admin,
 * activate or switch) completes it at once, in the activation's transaction:
 *  - a 'bonus' card is credited to the bonus wallet as any card, then released per its release type exactly as a
 *    completed card is (releaseRollOverBonusToCash): Bonus Amount Only pays the card amount to cash, the bonus wallet
 *    is zeroed, and the card is completed;
 *  - a 'main' card credits nothing on activation and pays its amount into the main wallet (releaseMainWalletBonus).
 * A card with wagering left, and a card that is not Roll Over, is activated as before.
 *
 * Cards already stuck (active Roll Over cards with wagering_req 0 that never completed) are completed and released by
 * the expiry run (the 15-minute job and the lazy per-player run): each in its own transaction that locks the wallet,
 * then the card, and re-checks the card under the lock, so a second or concurrent run releases nothing.
 *
 * No database: a drizzle pg-proxy (sqlFake) answers the reads and records every statement. The same rules against
 * real Postgres are in user-backend/src/repos/bonusActivationHygiene.integration.test.ts.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { activateBonusAwardCore } from './bonusAwardActivation.js'
import { switchBonusAwardCore } from './bonusAwardSwitch.js'
import { expireOverdueBonusAwards } from './bonusExpiry.js'
import { BONUS_MAIN_WALLET_RELEASE_META_TYPE } from './bonusWageringWallet.js'
import { has, insertedValues, sqlFake, type Route, type Statement } from './__tests__/sqlFake.js'

const USER = 4830
const TENANT = 'default' // 'default' skips the whitelabel credit deduction, which is not what these tests are about
const CARD = 91
const NOW = new Date('2026-12-12T12:00:00.000Z')

const starts = (prefix: string) => (st: Statement[]) => st.filter((s) => s.flat.startsWith(prefix))
const walletUpdates = starts('update "wallets"')
const ledgerInserts = starts('insert into "ledger_entries"')
const awardUpdates = starts('update "bonus_awards"')
const metaOf = (s: Statement) => {
  const m = insertedValues(s).meta
  return (typeof m === 'string' ? JSON.parse(m) : m) as Record<string, unknown>
}
const ledgerTypes = (st: Statement[]) => ledgerInserts(st).map((s) => metaOf(s).type)
function setValue(s: Statement, column: string): unknown {
  const m = new RegExp(`"${column}" = \\$(\\d+)`).exec(s.flat)
  return m ? s.params[Number(m[1]) - 1] : undefined
}
const cardSetTo = (status: string, id: number) => (st: Statement[]) =>
  awardUpdates(st).filter((s) => setValue(s, 'status') === status && s.params.includes(id))

/** The statements between the first begin and its commit / rollback. */
function firstTransaction(statements: Statement[]): Statement[] {
  const begin = statements.findIndex((s) => s.flat === 'begin')
  assert.notEqual(begin, -1, 'no transaction ran')
  const end = statements.findIndex((s, i) => i > begin && (s.flat === 'commit' || s.flat === 'rollback'))
  return statements.slice(begin + 1, end)
}

type CardOpts = { wallet: 'bonus' | 'main' | null; wageringReq?: string; distribution?: string; releaseType?: string; amount?: string }

/** The routes a release reads: the card for releaseRollOverBonusToCash, the wallet it reads (bonus card), the claim (main card). */
function releaseRoutes(o: CardOpts & { id: number; bonusAfterCredit: string; cash: string }): Route[] {
  return [
    {
      match: has('select', '"release_type"', '"completed_at"', 'from "bonus_awards"'),
      rows: [{
        amount: o.amount ?? '100', wagering_req: o.wageringReq ?? '0', current_wagering: '0', status: 'active', completed_at: null,
        distribution_type: o.distribution ?? 'roll_over', release_type: o.releaseType ?? 'bonus_amount_only', currency: 'INR',
        wagering_wallet: o.wallet,
      }],
    },
    // releaseRollOverBonusToCash reads the wallet without a lock (the activation holds it already).
    {
      match: (s) => s.flat.startsWith('select') && s.flat.includes('from "wallets"') && !s.flat.includes('for update'),
      rows: [{ id: 900, tenant: TENANT, user_id: USER, cash: o.cash, bonus: o.bonusAfterCredit, exposure: '0' }],
    },
    // releaseMainWalletBonus claims the card with an update guarded on completed_at is null.
    { match: (s) => s.flat.startsWith('update "bonus_awards"') && s.flat.includes('"completed_at" is null'), rows: [{ id: o.id }] },
  ]
}

function activationWorld(o: CardOpts & { active?: Record<string, unknown>[] }) {
  const amount = o.amount ?? '100'
  const fake = sqlFake([
    { match: has('from "users"'), rows: [{ player_type: 'REGULAR', bonus_allowed: true }] },
    { match: has('from "wallets"', 'for update'), rows: [{ id: 900, cash: '1000', bonus: '0', exposure: '0' }] },
    ...releaseRoutes({ ...o, id: CARD, bonusAfterCredit: o.wallet === 'main' ? '0' : amount, cash: '1000' }),
    { match: has('from "bonus_awards"', 'for update'), rows: [{ id: CARD, status: 'pending', deposit_ref: 'dr:9' }] },
    {
      match: has('from "bonus_awards"', 'inner join "bonus_campaigns"'),
      rows: [{
        id: CARD, status: 'pending', campaign_id: 61, amount, currency: 'INR', awarded_at: null,
        first_deposit_required: false, first_deposit_unlocked: false, distribution_type: o.distribution ?? 'roll_over',
        expiry_bonus_days: null, wagering_wallet: o.wallet, wagering_req: o.wageringReq ?? '0',
      }],
    },
    { match: (s) => has('from "bonus_awards"')(s) && s.params.includes('active'), rows: o.active ?? [] },
  ])
  const deps = {
    userId: USER,
    tenant: TENANT,
    db: fake.db as any,
    ensureWallet: async () => ({ id: 900, cash: '1000', bonus: '0', exposure: '0' }),
    getWhitelabelCurrency: async () => 'INR',
  }
  return { ...fake, deps }
}

describe('activating a Roll Over card with Wagering 0', () => {
  test('a bonus card (Bonus Amount Only) is credited, released to cash and completed in the same transaction', async () => {
    const w = activationWorld({ wallet: 'bonus' })
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    const tx = firstTransaction(w.statements)

    assert.equal(cardSetTo('active', CARD)(tx).length, 1, 'the card is activated (activated_at stamped) first')
    assert.equal(cardSetTo('completed', CARD)(tx).length, 1, 'then completed, inside the activation\'s transaction')
    assert.deepEqual(ledgerTypes(tx), ['bonus', 'bonus_release'], 'the bonus wallet credit, then the release to cash')
    const release = ledgerInserts(tx).find((s) => metaOf(s).type === 'bonus_release')!
    assert.equal(Number(insertedValues(release).amount), 100, 'Bonus Amount Only: the card amount goes to cash')
    const writes = walletUpdates(tx)
    const last = writes[writes.length - 1]
    assert.equal(Number(setValue(last, 'cash')), 1100)
    assert.equal(Number(setValue(last, 'bonus')), 0, 'the bonus wallet is zeroed, as for a completed card')
    assert.equal(w.statements.filter((s) => s.flat === 'commit').length, 1)
  })

  test('a bonus card (Total Bonus Wallet) releases the whole bonus wallet', async () => {
    const w = activationWorld({ wallet: null, releaseType: 'total_bonus_wallet' })
    await activateBonusAwardCore({ ...w.deps, bonusId: CARD })
    const tx = firstTransaction(w.statements)
    assert.equal(cardSetTo('completed', CARD)(tx).length, 1)
    assert.deepEqual(ledgerTypes(tx), ['bonus', 'bonus_release'])
  })

  test('a main card credits nothing on activation and pays its amount into the main wallet', async () => {
    const w = activationWorld({ wallet: 'main' })
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    const tx = firstTransaction(w.statements)
    assert.equal(cardSetTo('active', CARD)(tx).length, 1)
    const claim = awardUpdates(tx).find((s) => s.flat.includes('"completed_at" is null'))
    assert.ok(claim, 'releaseMainWalletBonus claims the card')
    assert.deepEqual(ledgerTypes(tx), [BONUS_MAIN_WALLET_RELEASE_META_TYPE], 'no bonus wallet credit; one main wallet release')
    const [write, ...more] = walletUpdates(tx)
    assert.equal(more.length, 0)
    assert.equal(Number(setValue(write, 'cash')), 1100)
    assert.equal(setValue(write, 'bonus'), undefined, 'the bonus wallet is not touched')
  })

  test('a card with wagering left is only activated, as before', async () => {
    for (const wallet of ['bonus', 'main'] as const) {
      const w = activationWorld({ wallet, wageringReq: '500' })
      await activateBonusAwardCore({ ...w.deps, bonusId: CARD })
      assert.equal(cardSetTo('completed', CARD)(w.statements).length, 0, `${wallet}: not completed`)
      assert.equal(ledgerTypes(w.statements).filter((t) => t !== 'bonus').length, 0, `${wallet}: nothing released`)
    }
  })

  test('a card that is not Roll Over is not released by this rule', async () => {
    const w = activationWorld({ wallet: null, distribution: 'instant_otp' })
    await activateBonusAwardCore({ ...w.deps, bonusId: CARD })
    assert.equal(cardSetTo('completed', CARD)(w.statements).length, 0)
    assert.deepEqual(ledgerTypes(w.statements), ['bonus'])
  })
})

describe('switching to a Roll Over card with Wagering 0', () => {
  const OLD = 50
  const old = [{ id: OLD, amount: '200', currency: 'INR', campaign_id: 4, wagering_wallet: null }]

  test('the old card is forfeited as today; the new bonus card is credited, released and completed', async () => {
    const w = activationWorld({ wallet: null, active: old })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    const tx = firstTransaction(w.statements)
    assert.equal(cardSetTo('cancelled', OLD)(tx).length, 1)
    assert.equal(cardSetTo('completed', CARD)(tx).length, 1)
    assert.ok(ledgerTypes(tx).includes('bonus_release'))
  })

  test('a new main card pays its amount into the main wallet', async () => {
    const w = activationWorld({ wallet: 'main', active: old })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    const tx = firstTransaction(w.statements)
    assert.ok(awardUpdates(tx).some((s) => s.flat.includes('"completed_at" is null')), 'the main card is claimed and paid')
    assert.ok(ledgerTypes(tx).includes(BONUS_MAIN_WALLET_RELEASE_META_TYPE))
  })
})

// ---------------------------------------------------------------------------------------------------------------
const STUCK = 41
type Locked = { id: number; status: string; wagering_req: string; current_wagering: string; distribution_type: string | null; wagering_wallet: string | null }
const stuck = (over: Partial<Locked> = {}): Locked => ({
  id: STUCK, status: 'active', wagering_req: '0', current_wagering: '0', distribution_type: 'roll_over', wagering_wallet: null, ...over,
})
const isZeroWageringRead = (s: Statement) => s.flat.startsWith('select') && s.flat.includes('"wagering_req", 0) <= 0') && !s.flat.includes('for update')

function expiryWorld(o: { candidates?: Record<string, unknown>[]; locked?: Locked[]; wallet?: 'bonus' | 'main' | null }) {
  const fake = sqlFake([
    { match: (s) => s.flat.startsWith('update "bonus_awards"') && s.params.includes('pending'), rows: [] },
    { match: isZeroWageringRead, rows: o.candidates ?? [{ id: STUCK, user_id: USER, tenant: TENANT }] },
    // The overdue active cards with wagering left: none here.
    { match: (s) => s.flat.startsWith('select') && s.flat.includes('"current_wagering", 0) < coalesce'), rows: [] },
    { match: has('from "wallets"', 'for update'), rows: [{ id: 900, cash: '1000', bonus: '100', exposure: '0' }] },
    ...releaseRoutes({ wallet: o.wallet ?? null, id: STUCK, bonusAfterCredit: '100', cash: '1000' }),
    { match: has('from "bonus_awards"', 'for update'), rows: o.locked ?? [stuck({ wagering_wallet: o.wallet ?? null })] },
  ])
  return fake
}

describe('the expiry run releases cards already stuck at Wagering 0', () => {
  test('the candidates read asks for active Roll Over cards with no wagering, scoped to the run', async () => {
    const w = expiryWorld({ candidates: [] })
    const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: w.db })
    const read = w.statements.find(isZeroWageringRead)
    assert.ok(read, 'the run looks for stuck cards')
    for (const p of ['active', 'roll_over', USER, TENANT]) assert.ok(read!.params.includes(p), `the read carries ${String(p)}`)
    assert.deepEqual(result.zeroWageringReleased, [])
    assert.equal(w.statements.filter((s) => s.flat === 'begin').length, 0, 'nothing stuck, no transaction')
  })

  test('a stuck bonus card: wallet locked, then the card, then released to cash and completed', async () => {
    const w = expiryWorld({})
    const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: w.db })
    assert.deepEqual(result.zeroWageringReleased, [{ awardId: STUCK, userId: USER, tenant: TENANT }])
    assert.equal(result.failed, 0)
    const tx = firstTransaction(w.statements)
    assert.ok(has('from "wallets"', 'for update')(tx[0]), `the wallet row is locked first; got: ${tx[0]?.flat}`)
    assert.ok(has('from "bonus_awards"', 'for update')(tx[1]) && tx[1].params.includes(STUCK), `then the card row; got: ${tx[1]?.flat}`)
    assert.equal(cardSetTo('completed', STUCK)(tx).length, 1)
    assert.deepEqual(ledgerTypes(tx), ['bonus_release'], 'released per its release type; it was credited on activation')
  })

  test('a stuck main card pays its amount into the main wallet', async () => {
    const w = expiryWorld({ wallet: 'main' })
    const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: w.db })
    assert.deepEqual(result.zeroWageringReleased.map((r) => r.awardId), [STUCK])
    assert.deepEqual(ledgerTypes(firstTransaction(w.statements)), [BONUS_MAIN_WALLET_RELEASE_META_TYPE])
  })

  for (const [why, locked] of [
    ['another run already released it', stuck({ status: 'completed' })],
    ['it was cancelled meanwhile', stuck({ status: 'cancelled' })],
    ['it has wagering to do', stuck({ wagering_req: '500' })],
    ['it is not Roll Over', stuck({ distribution_type: 'instant_otp' })],
  ] as const) {
    test(`a card re-checked under the lock is left alone when ${why}`, async () => {
      const w = expiryWorld({ locked: [locked] })
      const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: w.db })
      assert.deepEqual(result.zeroWageringReleased, [])
      assert.equal(walletUpdates(w.statements).length + ledgerInserts(w.statements).length + awardUpdates(w.statements).filter((s) => !s.params.includes('pending')).length, 0, 'nothing changes')
    })
  }
})
