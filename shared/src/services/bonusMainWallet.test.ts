/**
 * Wagering Wallet 'main' for Roll Over bonuses (owner approved 2026-12-12). A 'main' card:
 *  1. is awarded pending like any deposit card, with wagering_req = DEPOSIT x campaign.wagering (a 'bonus' card keeps
 *     bonus x wagering) and the campaign's wagering_wallet copied onto it;
 *  2. on activation (or a switch to it) becomes active with activated_at stamped, and credits nothing: no wallet
 *     write, no ledger row. One active card at a time still holds across both kinds;
 *  3. counts only main (cash) wallet stakes, placed after activated_at, under the campaign's domain and game rules;
 *     bonus-wallet stakes count only toward 'bonus' cards; referral-bonus stakes count toward nothing;
 *  4. on completion pays only its bonus amount into the main wallet (ledger meta.type bonus_main_wallet_release,
 *     wallet_ledger cash credit of category bonus_transfer), whatever its release type, never touching the bonus
 *     wallet, and never twice (the release claims the card with an UPDATE guarded on completed_at IS NULL);
 *  5. on a switch away or an expiry changes status only: its money was never in the bonus wallet.
 *
 * No database: a drizzle pg-proxy (sqlFake) answers the reads and records every statement.
 */
import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { awardBonus, updateBonusWagering } from './bonusService.js'
import { BONUS_ACTIVATION_ALREADY_ACTIVE_MESSAGE, activateBonusAwardCore } from './bonusAwardActivation.js'
import { switchBonusAwardCore } from './bonusAwardSwitch.js'
import { expireOverdueBonusAwards } from './bonusExpiry.js'
import { activeMatkaBonus, updateMatkaBonusWagering } from '../matka/bonus.js'
import { BONUS_MAIN_WALLET_RELEASE_META_TYPE, MAIN_WAGERING_WALLET_NEEDS_DEPOSIT_MESSAGE } from './bonusWageringWallet.js'
import { has, insertedValues, sqlFake, type Statement } from './__tests__/sqlFake.js'

const USER = 4820
const TENANT = 'main-wallet-test'

afterEach(() => mock.restoreAll())

const starts = (prefix: string) => (st: Statement[]) => st.filter((s) => s.flat.startsWith(prefix))
const walletUpdates = starts('update "wallets"')
const ledgerInserts = starts('insert into "ledger_entries"')
const walletLedgerInserts = starts('insert into "wallet_ledger"')
const awardUpdates = starts('update "bonus_awards"')
const valuesOf = (s: Statement) => insertedValues(s)
const metaOf = (s: Statement) => {
  const m = valuesOf(s).meta
  return (typeof m === 'string' ? JSON.parse(m) : m) as Record<string, unknown>
}
/** The value a SET assigns to a column of an update statement. */
function setValue(s: Statement, column: string): unknown {
  const m = new RegExp(`"${column}" = \\$(\\d+)`).exec(s.flat)
  return m ? s.params[Number(m[1]) - 1] : undefined
}

// ---------------------------------------------------------------------------------------------------------------
describe('1. awarding a card', () => {
  const campaign = (over: Record<string, unknown> = {}) => ({
    id: 61, tenant: TENANT, name: 'Deposit main', domain: 'casino', type: 'deposit', status: 'active', currency: 'INR',
    amount_type: 'percentage', percentage: '10', distribution_type: 'roll_over', wagering: '5', wagering_wallet: 'main',
    ...over,
  })
  function world(c: Record<string, unknown>) {
    return sqlFake([
      { match: has('from "app_configs"'), rows: [{ time_zone: 'UTC' }] },
      { match: has('from "bonus_campaigns"'), rows: [c] },
      { match: has('from "users"'), rows: [{ bonus_allowed: true }] },
      { match: has('from "bonus_awards"'), rows: [] },
      { match: has('insert into "bonus_awards"'), rows: [{ id: 9100 }] },
    ])
  }
  const inserted = (st: Statement[]) => starts('insert into "bonus_awards"')(st).map(valuesOf)

  for (const type of ['deposit', 'daily_first_deposit']) {
    test(`a main ${type} card needs deposit x wagering and carries wagering_wallet main`, async () => {
      const { tx, statements } = world(campaign({ type }))
      const r = await awardBonus({ userId: USER, tenant: TENANT, campaignId: 61, depositAmount: 500, depositRef: 'dr:5', tx })
      assert.equal(r.success, true, r.message)
      const [v] = inserted(statements)
      assert.equal(v.wagering_wallet, 'main')
      assert.equal(Number(v.wagering_req), 2500, '500 deposit x 5 wagering, not the 50 bonus x 5')
      assert.equal(Number(v.amount), 50)
      assert.equal(Number(v.trigger_amount), 500)
      assert.equal(v.deposit_ref, 'dr:5')
      assert.equal(v.status, 'pending')
    })
  }

  test('a bonus card is unchanged: bonus x wagering, wagering_wallet bonus', async () => {
    const { tx, statements } = world(campaign({ wagering_wallet: 'bonus' }))
    const r = await awardBonus({ userId: USER, tenant: TENANT, campaignId: 61, depositAmount: 500, depositRef: 'dr:5', tx })
    assert.equal(r.success, true, r.message)
    const [v] = inserted(statements)
    assert.equal(v.wagering_wallet, 'bonus')
    assert.equal(Number(v.wagering_req), 250)
  })

  test('a campaign stored main whose type cannot have it still awards a bonus card', async () => {
    const { tx, statements } = world(campaign({ type: 'signup', amount_type: 'fixed', amount: '100', percentage: null }))
    const r = await awardBonus({ userId: USER, tenant: TENANT, campaignId: 61, tx })
    assert.equal(r.success, true, r.message)
    const [v] = inserted(statements)
    assert.equal(v.wagering_wallet, 'bonus')
    assert.equal(Number(v.wagering_req), 500)
  })

  test('a main card with no deposit to base its wagering on is refused', async () => {
    const { tx, statements } = world(campaign({ amount_type: 'fixed', amount: '100', percentage: null }))
    const r = await awardBonus({ userId: USER, tenant: TENANT, campaignId: 61, tx })
    assert.deepEqual(r, { success: false, message: MAIN_WAGERING_WALLET_NEEDS_DEPOSIT_MESSAGE })
    assert.equal(inserted(statements).length, 0)
  })
})

// ---------------------------------------------------------------------------------------------------------------
const CARD = 71
function claimWorld(opts: { card: 'main' | 'bonus' | null; active?: Record<string, unknown>[] }) {
  const fake = sqlFake([
    { match: has('from "users"'), rows: [{ player_type: 'REGULAR', bonus_allowed: true }] },
    // The player's wallet row, locked first by every claim (bonusOneActiveCard.test.ts).
    { match: has('from "wallets"', 'for update'), rows: [{ id: 900, cash: '1000', bonus: '75', exposure: '0' }] },
    { match: has('from "bonus_awards"', 'for update'), rows: [{ id: CARD, status: 'pending', deposit_ref: 'dr:5' }] },
    {
      match: has('from "bonus_awards"', 'inner join "bonus_campaigns"'),
      rows: [{
        id: CARD, status: 'pending', campaign_id: 61, amount: '50', currency: 'INR', awarded_at: null,
        first_deposit_required: false, first_deposit_unlocked: false, distribution_type: 'roll_over',
        // Wagering to do: a card with none completes on activation (bonusZeroWagering.test.ts).
        expiry_bonus_days: null, wagering_wallet: opts.card, wagering_req: '2500',
      }],
    },
    { match: (s) => has('from "bonus_awards"')(s) && s.params.includes('active'), rows: opts.active ?? [] },
  ])
  const deps = {
    userId: USER,
    tenant: 'default',
    db: fake.db as any,
    ensureWallet: async () => ({ id: 900, cash: '1000', bonus: '75', exposure: '0' }),
    getWhitelabelCurrency: async () => 'INR',
  }
  return { ...fake, deps }
}
const cardSetTo = (status: string, id: number) => (st: Statement[]) =>
  awardUpdates(st).find((s) => s.params.includes(status) && s.params.includes(id))

describe('2. activating a main card', () => {
  test('becomes active with activated_at, credits nothing, and still cancels the deposit\'s other cards', async () => {
    const w = claimWorld({ card: 'main' })
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    const set = cardSetTo('active', CARD)(w.statements)
    assert.ok(set, 'the card is set active')
    assert.match(set!.flat, /"activated_at" = \$/)
    assert.equal(walletUpdates(w.statements).length, 0, 'no wallet write')
    assert.equal(ledgerInserts(w.statements).length, 0, 'no ledger row')
    assert.equal(walletLedgerInserts(w.statements).length, 0, 'no wallet_ledger row')
    const cancels = awardUpdates(w.statements).filter((s) => s.params.includes('cancelled'))
    assert.equal(cancels.length, 1)
    assert.ok(cancels[0].params.includes('dr:5') && cancels[0].flat.includes('"id" <> $'), 'the other cards of the deposit are cancelled')
  })

  test('a bonus card still credits the bonus wallet', async () => {
    const w = claimWorld({ card: null })
    await activateBonusAwardCore({ ...w.deps, bonusId: CARD })
    assert.equal(walletUpdates(w.statements).length, 1)
    assert.deepEqual(ledgerInserts(w.statements).map((s) => metaOf(s).type), ['bonus'])
  })

  test('one active card at a time holds across both kinds', async () => {
    const w = claimWorld({ card: 'bonus', active: [{ id: 50, wagering_wallet: 'main' }] })
    await assert.rejects(activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { message: BONUS_ACTIVATION_ALREADY_ACTIVE_MESSAGE })
    const w2 = claimWorld({ card: 'main', active: [{ id: 50, wagering_wallet: null }] })
    await assert.rejects(activateBonusAwardCore({ ...w2.deps, bonusId: CARD }), { message: BONUS_ACTIVATION_ALREADY_ACTIVE_MESSAGE })
  })
})

describe('2/5. switching', () => {
  const OLD = 50
  const old = (wallet: 'main' | null) => [{ id: OLD, amount: '200', currency: 'INR', campaign_id: 4, wagering_wallet: wallet }]

  test('from a bonus card to a main card: the bonus card is forfeited as today, the main card credits nothing', async () => {
    const w = claimWorld({ card: 'main', active: old(null) })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    assert.ok(cardSetTo('cancelled', OLD)(w.statements), 'the old card is cancelled')
    const writes = walletUpdates(w.statements)
    assert.equal(writes.length, 1, 'only the zeroing of the bonus wallet')
    assert.equal(setValue(writes[0], 'bonus'), '0')
    assert.deepEqual(ledgerInserts(w.statements).map((s) => metaOf(s).type), ['bonus_switch_debit'])
    assert.deepEqual(walletLedgerInserts(w.statements).map((s) => valuesOf(s).category), ['bonus_forfeit'])
    const set = cardSetTo('active', CARD)(w.statements)
    assert.ok(set)
    assert.match(set!.flat, /"activated_at" = \$/)
  })

  test('from a main card to a bonus card: no forfeit of the bonus wallet, the bonus card is credited on top', async () => {
    const w = claimWorld({ card: null, active: old('main') })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    assert.ok(cardSetTo('cancelled', OLD)(w.statements), 'the old card is cancelled')
    assert.deepEqual(ledgerInserts(w.statements).map((s) => metaOf(s).type), ['bonus'], 'no bonus_switch_debit')
    const writes = walletUpdates(w.statements)
    assert.equal(writes.length, 1)
    assert.equal(Number(setValue(writes[0], 'bonus')), 125, 'the 75 already there plus the new card\'s 50')
  })

  test('from a main card to a main card: no wallet change at all', async () => {
    const w = claimWorld({ card: 'main', active: old('main') })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    assert.ok(cardSetTo('cancelled', OLD)(w.statements))
    assert.ok(cardSetTo('active', CARD)(w.statements))
    assert.equal(walletUpdates(w.statements).length, 0)
    assert.equal(ledgerInserts(w.statements).length, 0)
    assert.equal(walletLedgerInserts(w.statements).length, 0)
  })
})

// ---------------------------------------------------------------------------------------------------------------
const ACTIVATED = '2026-12-12T10:00:00.000Z'
const mainCard = (over: Record<string, unknown> = {}) => ({
  id: 81, campaign_id: 61, user_id: USER, domain: 'global', type: 'deposit', amount: '50', currency: 'INR',
  wagering_req: '2500', current_wagering: '100', status: 'active', rules_json: {}, distribution_type: 'roll_over',
  wagering_wallet: 'main', activated_at: ACTIVATED, ...over,
})
const bonusCard = (over: Record<string, unknown> = {}) => mainCard({ id: 82, wagering_wallet: null, ...over })

function wageringWorld(cards: Record<string, unknown>[], opts: { claim?: boolean; release?: Record<string, unknown> } = {}) {
  return sqlFake([
    {
      match: has('select', 'from "bonus_awards"', 'inner join "bonus_campaigns"', '"current_wagering"', '"rules_json"'),
      rows: cards,
    },
    {
      match: has('select', '"completed_at"', 'from "bonus_awards"'),
      rows: [{
        amount: '50', wagering_req: '2500', current_wagering: '2550', status: 'completed', completed_at: null,
        distribution_type: 'roll_over', release_type: 'total_bonus_wallet', currency: 'INR', wagering_wallet: 'main',
        ...opts.release,
      }],
    },
    { match: has('from "wallets"', 'for update'), rows: [{ id: 900, cash: '1000', bonus: '40', exposure: '100' }] },
    // The card locked as still active (updateBonusWagering locks it after the wallet, before writing).
    {
      match: (s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"') && s.flat.includes('for update'),
      rows: (s) => cards.filter((c) => s.params.includes(c.id)).map((c) => ({ id: c.id })),
    },
    {
      match: (s) => s.flat.startsWith('update "bonus_awards"') && s.flat.includes('"completed_at" is null'),
      rows: (s) => (opts.claim === false ? [] : [{ id: s.params.find((p) => p === 81) ?? 81 }]),
    },
    // The atomic increment: the database adds the stake and completes the card in the same statement.
    {
      match: (s) => s.flat.startsWith('update "bonus_awards"') && s.flat.includes('"current_wagering" = coalesce('),
      rows: (s) => {
        const c = cards.find((x) => s.params.includes(x.id))!
        const next = Number(c.current_wagering) + Number(incrementOf(s))
        const req = Number(c.wagering_req)
        return [{ id: c.id, current_wagering: String(next), wagering_req: c.wagering_req, status: req > 0 && next >= req ? 'completed' : 'active' }]
      },
    },
    { match: has('update "bonus_awards"', 'returning'), rows: (s) => [{ id: s.params.find((p) => p === 81 || p === 82) }] },
  ])
}
const wageringWrites = (st: Statement[]) => awardUpdates(st).filter((s) => !s.flat.includes('"completed_at" is null'))
/** The amount an atomic wagering write adds (current_wagering = coalesce(current_wagering, 0) + $n). */
function incrementOf(s: Statement): unknown {
  const m = /"current_wagering" = coalesce\("bonus_awards"\."current_wagering", 0\) \+ \$(\d+)/.exec(s.flat)
  return m ? s.params[Number(m[1]) - 1] : undefined
}

describe('3. which stakes count', () => {
  test('a main (cash) wallet stake counts toward an active main card', async () => {
    const { db, statements } = wageringWorld([mainCard()])
    await updateBonusWagering(USER, TENANT, 200, 'casino', 'g1', 'cash', db)
    const [write] = wageringWrites(statements)
    assert.ok(write, 'the card\'s wagering is written')
    assert.equal(Number(incrementOf(write)), 200, 'the stake is added in SQL (100 already there + 200)')
    const read = statements.find((s) => s.flat.startsWith('select') && s.flat.includes('"rules_json"'))!
    assert.match(read.flat, /"wagering_wallet" = \$/, 'the read asks for main cards only')
    assert.ok(read.params.includes('main'))
  })

  test('a cash stake does not count toward a bonus card', async () => {
    const { db, statements } = wageringWorld([bonusCard()])
    await updateBonusWagering(USER, TENANT, 200, 'casino', 'g1', 'cash', db)
    assert.equal(wageringWrites(statements).length, 0)
  })

  test('a bonus wallet stake does not count toward a main card, and still counts toward a bonus card', async () => {
    const w1 = wageringWorld([mainCard()])
    await updateBonusWagering(USER, TENANT, 200, 'casino', 'g1', 'bonus', w1.db)
    assert.equal(wageringWrites(w1.statements).length, 0)
    const w2 = wageringWorld([bonusCard()])
    await updateBonusWagering(USER, TENANT, 200, 'casino', 'g1', 'bonus', w2.db)
    assert.equal(wageringWrites(w2.statements).length, 1)
    const w3 = wageringWorld([bonusCard()])
    await updateBonusWagering(USER, TENANT, 200, 'casino', 'g1', undefined, w3.db)
    assert.equal(wageringWrites(w3.statements).length, 1, 'no wallet type is still the bonus path')
  })

  test('a referral-bonus stake reads nothing', async () => {
    const { db, statements } = wageringWorld([mainCard()])
    await updateBonusWagering(USER, TENANT, 200, 'casino', 'g1', 'referralBonus', db)
    assert.equal(statements.length, 0)
  })

  test('a bet placed before the card was activated does not count; one placed after does', async () => {
    const before = wageringWorld([mainCard()])
    await updateBonusWagering(USER, TENANT, 200, 'sports', undefined, 'cash', before.db, { placedAt: new Date('2026-12-12T09:59:59.000Z') })
    assert.equal(wageringWrites(before.statements).length, 0)
    const after = wageringWorld([mainCard()])
    await updateBonusWagering(USER, TENANT, 200, 'sports', undefined, 'cash', after.db, { placedAt: '2026-12-12T10:00:01.000Z' })
    assert.equal(wageringWrites(after.statements).length, 1)
  })

  test('the campaign\'s game rules and weights apply to main cards', async () => {
    const other = wageringWorld([mainCard({ rules_json: { casinoGameIds: ['g2'] } })])
    await updateBonusWagering(USER, TENANT, 200, 'casino', 'g1', 'cash', other.db)
    assert.equal(wageringWrites(other.statements).length, 0, 'a game outside the campaign does not count')
    const weighted = wageringWorld([mainCard({ rules_json: { casinoGameWeights: { g1: 0.5 } } })])
    await updateBonusWagering(USER, TENANT, 200, 'casino', 'g1', 'cash', weighted.db)
    assert.equal(Number(incrementOf(wageringWrites(weighted.statements)[0])), 100, '200 x weight 0.5')
  })
})

describe('4. completing a main card', () => {
  test('pays only the bonus amount into the main wallet, once, whatever the release type', async () => {
    const { db, statements } = wageringWorld([mainCard({ current_wagering: '2400' })])
    await updateBonusWagering(USER, 'default', 150, 'casino', 'g1', 'cash', db)
    const [write] = wageringWrites(statements)
    assert.ok(write.params.includes('completed'), 'the card completes')

    const claim = awardUpdates(statements).find((s) => s.flat.includes('"completed_at" is null'))
    assert.ok(claim, 'the release claims the card with an update guarded on completed_at is null')
    assert.ok(claim!.params.includes('completed'))

    const writes = walletUpdates(statements)
    assert.equal(writes.length, 1)
    assert.equal(Number(setValue(writes[0], 'cash')), 1050)
    assert.equal(setValue(writes[0], 'bonus'), undefined, 'the bonus wallet is not touched')

    const [ledger, ...moreLedger] = ledgerInserts(statements)
    assert.equal(moreLedger.length, 0)
    const lv = valuesOf(ledger)
    assert.equal(lv.type, 'credit')
    assert.equal(Number(lv.amount), 50)
    assert.equal(Number(lv.balance_before), 1000)
    assert.equal(Number(lv.balance_after), 1050)
    assert.equal(metaOf(ledger).type, BONUS_MAIN_WALLET_RELEASE_META_TYPE)
    assert.equal(metaOf(ledger).bonusAwardId, 81)

    const [wl, ...moreWl] = walletLedgerInserts(statements)
    assert.equal(moreWl.length, 0, 'no bonus wallet row')
    const wv = valuesOf(wl)
    assert.deepEqual([wv.wallet_type, wv.category, wv.direction, Number(wv.amount)], ['cash', 'bonus_transfer', 'credit', 50])
    assert.deepEqual([Number(wv.balance_before), Number(wv.balance_after)], [900, 950], 'available = cash - exposure')
    assert.deepEqual([wv.reference_type, wv.reference_id], ['bonus_award', '81'])

    const begin = statements.findIndex((s) => s.flat === 'begin')
    const commit = statements.findIndex((s) => s.flat === 'commit')
    assert.ok(begin >= 0 && commit > begin, 'the release runs in one transaction')
    const lock = statements.findIndex((s) => s.flat.includes('from "wallets"') && s.flat.includes('for update'))
    assert.ok(lock > begin && lock < statements.indexOf(claim!), 'the wallet is locked before the card is claimed')
  })

  test('a card another release already claimed pays nothing', async () => {
    const { db, statements } = wageringWorld([mainCard({ current_wagering: '2400' })], { claim: false })
    await updateBonusWagering(USER, 'default', 150, 'casino', 'g1', 'cash', db)
    assert.equal(walletUpdates(statements).length, 0)
    assert.equal(ledgerInserts(statements).length, 0)
    assert.equal(walletLedgerInserts(statements).length, 0)
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('5. a main card that expires', () => {
  test('just becomes expired: no wallet write, no ledger row', async () => {
    const NOW = new Date('2026-12-12T12:00:00.000Z')
    const fake = sqlFake([
      { match: (s) => s.flat.startsWith('update "bonus_awards"') && s.params.includes('pending'), rows: [] },
      { match: has('from "wallets"', 'for update'), rows: [{ id: 900, bonus: '250' }] },
      {
        match: has('from "bonus_awards"', 'for update'),
        rows: [{
          id: 31, user_id: USER, status: 'active', campaign_id: 7, currency: 'INR', current_wagering: '100',
          wagering_req: '5000', awarded_at: '2026-12-01T06:00:00.000Z', expiry_bonus_days: 3, wagering_wallet: 'main',
        }],
      },
      { match: (s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"'), rows: [{ id: 31, user_id: USER, tenant: TENANT }] },
    ])
    const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: fake.db })
    assert.deepEqual(result.activeExpired, [{ awardId: 31, userId: USER, tenant: TENANT, bonusRemoved: 0 }])
    assert.equal(walletUpdates(fake.statements).length, 0)
    assert.equal(ledgerInserts(fake.statements).length, 0)
    assert.equal(walletLedgerInserts(fake.statements).length, 0)
    assert.ok(awardUpdates(fake.statements).some((s) => s.params.includes('expired') && s.params.includes(31)))
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('3. Matka bonus-wallet bets and main cards', () => {
  const candidate = (id: number, wallet: 'main' | null) => ({
    id, campaign_id: 61, user_id: USER, domain: 'matka', type: 'deposit', amount: '50', currency: 'INR', status: 'active',
    rules_json: {}, first_deposit_required: false, first_deposit_unlocked: false, wagering_wallet: wallet,
    awarded_at: '2026-12-12T06:00:00.000Z', tenant: TENANT, valid_from: null, valid_to: null, start_date: null, end_date: null,
  })

  test('a bonus-wallet Matka bet is never funded by a main card', async () => {
    const only = sqlFake([{ match: has('from "bonus_awards"'), rows: [candidate(91, 'main')] }])
    await assert.rejects(activeMatkaBonus(only.tx, TENANT, USER, 'm1'), /No active bonus/)
    const both = sqlFake([{ match: has('from "bonus_awards"'), rows: [candidate(91, 'main'), candidate(92, null)] }])
    const picked = await activeMatkaBonus(both.tx, TENANT, USER, 'm1')
    assert.equal(picked.award.id, 92)
  })

  test('a bonus-wallet Matka stake settled against a main card adds no wagering', async () => {
    const { tx, statements } = sqlFake([
      {
        match: has('select', 'from "bonus_awards"', 'for update'),
        rows: [{ ...candidate(91, 'main'), wagering_req: '2500', current_wagering: '2400', distribution_type: 'roll_over' }],
      },
    ])
    await updateMatkaBonusWagering(tx, { tenant: TENANT, userId: USER, awardId: 91, stake: 20000n })
    assert.equal(awardUpdates(statements).length, 0)
  })
})
