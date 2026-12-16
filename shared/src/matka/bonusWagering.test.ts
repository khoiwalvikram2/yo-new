/**
 * A Matka bonus-wallet bet is pinned to the card that funded it (bonusAwardId). Its wagering:
 *  - counts only while that card is active: a card expired, forfeited or cancelled since the bet was placed earns
 *    nothing (counting it could complete an expired card and release bonus money to cash);
 *  - counts once per bet (bonus_wagering_contributions, betRef 'matka:<bet id>'): a re-declared result settles the bet
 *    again and must not count it twice;
 *  - is an atomic SQL increment that completes the card in the same statement;
 *  - on a result rollback, is taken back from a card still active (the bet's contribution is marked reversed, so the
 *    re-declare counts it once again). A card that already completed keeps its wagering and its paid release, and the
 *    rollback is NOT blocked (owner 2026-12-12; it used to throw 'Bonus funds were released ...').
 *
 * No database: a drizzle pg-proxy (sqlFake) answers the reads and records every statement.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { has, sqlFake, type Statement } from '../services/__tests__/sqlFake.js'
import { updateMatkaBonusWagering } from './bonus.js'

function card(status: string, over: Record<string, unknown> = {}) {
  return {
    id: 51,
    campaign_id: 3,
    user_id: 7,
    domain: 'matka',
    type: 'deposit',
    amount: '100',
    currency: 'INR',
    wagering_req: '100',
    current_wagering: '90',
    status,
    completed_at: status === 'completed' ? '2026-12-12T10:00:00.000Z' : null,
    rules_json: {},
    distribution_type: 'roll_over',
    tenant: 'wl',
    ...over,
  }
}

type Opts = { recorded?: boolean; claimed?: boolean; legacyInserted?: boolean; written?: 'active' | 'completed' }
function setup(status: string, opts: Opts = {}) {
  const { recorded = true, claimed = true, legacyInserted = true, written = 'active' } = opts
  return sqlFake([
    { match: has('select', 'from "bonus_awards"', 'inner join "bonus_campaigns"', 'for update'), rows: [card(status)] },
    { match: (s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"') && s.flat.includes('for update'), rows: status === 'active' ? [{ id: 51 }] : [] },
    { match: has('select', '"completed_at"', 'from "bonus_awards"'), rows: [] },
    { match: (s) => s.flat.startsWith('insert into "bonus_wagering_contributions"') && s.flat.includes('do update'), rows: recorded ? [{ id: 1 }] : [] },
    { match: (s) => s.flat.startsWith('insert into "bonus_wagering_contributions"') && s.flat.includes('do nothing'), rows: legacyInserted ? [{ id: 2 }] : [] },
    { match: has('update "bonus_wagering_contributions"'), rows: claimed ? [{ amount: '20.00' }] : [] },
    { match: (s) => s.flat.startsWith('update "bonus_awards"') && s.flat.includes('coalesce(') && s.flat.includes(' + '), rows: [{ id: 51, current_wagering: '110', wagering_req: '100', status: written }] },
    { match: has('update "bonus_awards"'), rows: [{ id: 51 }] },
  ])
}

const awardWrites = (st: Statement[]) => st.filter((s) => s.flat.startsWith('update "bonus_awards"'))
const contributionWrites = (st: Statement[]) => st.filter((s) => /^(insert into|update) "bonus_wagering_contributions"/.test(s.flat))
/** releaseRollOverBonusToCash's read of the card (the pinned read is the one with 'for update'). */
const released = (st: Statement[]) => st.some((s) => s.flat.startsWith('select') && s.flat.includes('"completed_at"') && !s.flat.includes('for update'))
const BET = 'matka:00000000-0000-0000-0000-0000000000b1'

describe('updateMatkaBonusWagering: settlement', () => {
  for (const status of ['expired', 'cancelled', 'completed']) {
    test(`a settled bet adds no wagering to a ${status} card`, async () => {
      const { tx, statements } = setup(status)
      await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET })
      assert.equal(awardWrites(statements).length, 0, `the ${status} card was written`)
      assert.equal(contributionWrites(statements).length, 0)
    })
  }

  test('an active card records the bet, adds the stake atomically and completes in the same statement', async () => {
    const { tx, statements } = setup('active', { written: 'completed' })
    await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET })
    const [ins] = contributionWrites(statements)
    assert.ok(ins, 'the bet was not recorded')
    assert.ok(ins.params.includes(51) && ins.params.includes(BET) && ins.params.includes('20.00'), JSON.stringify(ins.params))
    const [write] = awardWrites(statements)
    assert.ok(write, 'no wagering write for an active card')
    assert.match(write.flat, /"current_wagering" = coalesce\("bonus_awards"\."current_wagering", 0\) \+ \$\d+::numeric/)
    assert.ok(write.params.includes('20.00') && write.params.includes('completed') && write.params.includes('active'))
    assert.equal(released(statements), true, 'the completed roll_over card was not released')
  })

  test('a bet already counted for the card (a re-declared result) adds nothing and releases nothing', async () => {
    const { tx, statements } = setup('active', { recorded: false, written: 'completed' })
    await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET })
    assert.equal(awardWrites(statements).length, 0)
    assert.equal(released(statements), false)
  })

  test('the bonus is released only when the increment returned the card as completed', async () => {
    const { tx, statements } = setup('active', { written: 'active' })
    await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET })
    assert.equal(awardWrites(statements).length, 1)
    assert.equal(released(statements), false)
  })
})

describe('updateMatkaBonusWagering: result rollback', () => {
  test('an active card: the bet\'s recorded amount is taken back and its row marked reversed', async () => {
    const { tx, statements } = setup('active')
    await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET, reverse: true })
    const mark = statements.find((s) => s.flat.startsWith('update "bonus_wagering_contributions"'))
    assert.ok(mark && mark.params.includes(BET), 'the contribution was not marked reversed')
    const [sub] = awardWrites(statements)
    assert.match(sub.flat, /greatest\(coalesce\("bonus_awards"\."current_wagering", 0\) - \$\d+::numeric, 0\)/)
    assert.ok(sub.params.includes('20.00'))
  })

  test('a bet settled before contributions were recorded: its stake is taken back once and a reversed row written', async () => {
    const { tx, statements } = setup('active', { claimed: false })
    await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET, reverse: true })
    const legacy = statements.find((s) => s.flat.startsWith('insert into "bonus_wagering_contributions"'))
    assert.ok(legacy, 'no reversed row for the legacy bet')
    assert.match(legacy!.flat, /on conflict do nothing/)
    assert.ok(legacy!.params.includes('20.00'))
    assert.equal(awardWrites(statements).length, 1)
  })

  test('a bet whose contribution is already reversed is not taken back twice', async () => {
    const { tx, statements } = setup('active', { claimed: false, legacyInserted: false })
    await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET, reverse: true })
    assert.equal(awardWrites(statements).length, 0)
  })

  for (const status of ['completed', 'expired', 'cancelled']) {
    test(`a ${status} card: the rollback goes ahead (no throw) and the card's wagering is left as it is`, async () => {
      const { tx, statements } = setup(status)
      await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET, reverse: true })
      assert.equal(awardWrites(statements).length, 0)
      assert.equal(contributionWrites(statements).length, 0)
    })
  }
})

describe('updateMatkaBonusWagering: a card that no longer exists', () => {
  // matka_bets.bonus_award_id has no foreign key: a deleted card must not block the result or its correction.
  for (const reverse of [false, true]) {
    test(`${reverse ? 'a rollback' : 'a settlement'} writes nothing and does not throw`, async () => {
      const { tx, statements } = sqlFake([{ match: has('select', 'from "bonus_awards"'), rows: [] }])
      await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, betRef: BET, reverse })
      assert.equal(statements.filter((s) => !s.flat.startsWith('select')).length, 0)
    })
  }
})
