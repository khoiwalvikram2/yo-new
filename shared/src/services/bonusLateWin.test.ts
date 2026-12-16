/**
 * Late bonus money (owner 2026-12-12: "winnings are forfeited when the bet's bonus card was EXPIRED or FORFEITED before
 * the bet settled"). A bonus-wallet bet's win, or its refunded stake, goes into no wallet only when the card that funded
 * the bet can be identified and is now expired or cancelled (forfeited). Everything else is credited exactly as before:
 * a card that completed (its wagering done), a card still active, and a bet no card covered (a manual bonus-wallet
 * credit, money from before cards, a card that no longer exists).
 *  - a bet that names its card (Matka bonusAwardId; casino casino_bets.bonus_award_id): that card;
 *  - a bet that names none: the bonus-wallet card that was active when the bet was placed (activated at or before it,
 *    not ended before it); none when there is no placement time;
 *  - the note is one ledger_entries row, type 'void', amount 0, balance before = after (the bonus wallet is not
 *    touched), meta.type 'bonus_win_forfeited' with the bet ref, the card id, the amount, whether it was a win or a
 *    refund, and why (the card ended, or the win was already paid before a result rollback). Nothing else is written.
 *
 * No database: a drizzle pg-proxy (sqlFake) answers the reads and records every statement.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { has, insertedValues, sqlFake, type Statement } from './__tests__/sqlFake.js'
import {
  BONUS_WIN_FORFEITED_META_TYPE,
  bonusCardOfBet,
  cardForfeitsBonusMoney,
  cardHasEnded,
  forfeitBonusMoneyIfCardClosed,
  recordForfeitedBonusMoney,
} from './bonusLateWin.js'

const USER = 7
const TENANT = 'wl'

function world(cardRows: Record<string, unknown>[]) {
  return sqlFake([
    { match: has('select', 'from "bonus_awards"'), rows: cardRows },
    { match: has('select', 'from "wallets"'), rows: [{ id: 900, bonus: '35.50' }] },
  ])
}
const writes = (st: Statement[]) => st.filter((s) => !s.flat.startsWith('select'))
const metaOf = (s: Statement) => {
  const m = insertedValues(s).meta
  return (typeof m === 'string' ? JSON.parse(m) : m) as Record<string, unknown>
}

describe('the card that funded a bonus-wallet bet', () => {
  test('a bet that names its card: that card and its status; none when it no longer exists', async () => {
    for (const status of ['active', 'completed', 'expired', 'cancelled']) {
      const named = world([{ id: 51, status }])
      assert.deepEqual(await bonusCardOfBet(named.tx, { userId: USER, tenant: TENANT, bonusAwardId: 51, placedAt: '2026-12-12T10:00:00Z' }), { awardId: 51, status }, status)
      const read = named.statements[0]
      assert.ok(read.params.includes(51) && read.params.includes(USER) && read.params.includes(TENANT), 'the named card is read for this player and tenant')
    }
    const gone = world([])
    assert.equal(await bonusCardOfBet(gone.tx, { userId: USER, tenant: TENANT, bonusAwardId: 51 }), null)
  })

  test('a bet that names none: the bonus-wallet card that was active when it was placed', async () => {
    const some = world([{ id: 60, status: 'expired' }])
    const placedAt = new Date('2026-12-12T10:00:00.000Z')
    assert.deepEqual(await bonusCardOfBet(some.tx, { userId: USER, tenant: TENANT, placedAt }), { awardId: 60, status: 'expired' })
    const read = some.statements[0]
    assert.match(read.flat, /"bonus_awards"\."wagering_wallet" is null or "bonus_awards"\."wagering_wallet" = \$/, 'a main-wallet card holds no bonus-wallet money')
    assert.match(read.flat, /"bonus_awards"\."activated_at" is not null and "bonus_awards"\."activated_at" <= \$/, 'a card activated after the bet did not fund it')
    assert.match(read.flat, /coalesce\("bonus_awards"\."completed_at", "bonus_awards"\."admin_status_updated_at"\) > \$/, 'a card that ended before the bet did not fund it')
    assert.match(read.flat, /order by "bonus_awards"\."activated_at" desc/, 'the card activated last before the bet')
    assert.ok(read.params.includes(placedAt.toISOString()))
    assert.ok(read.params.includes('active'), 'a card still active covers every later bet')
    const none = world([])
    assert.equal(await bonusCardOfBet(none.tx, { userId: USER, tenant: TENANT, placedAt }), null)
  })

  test('no card named and no placement time: no card, nothing read', async () => {
    const { tx, statements } = world([{ id: 60, status: 'expired' }])
    assert.equal(await bonusCardOfBet(tx, { userId: USER, tenant: TENANT }), null)
    assert.equal(await bonusCardOfBet(tx, { userId: USER, tenant: TENANT, placedAt: 'not a date' }), null)
    assert.equal(statements.length, 0)
  })

  test('forfeits only expired or cancelled; a completed card has ended (a rollback takes nothing back) but does not forfeit', () => {
    const as = (status: string) => ({ awardId: 1, status })
    assert.deepEqual(['active', 'completed', 'expired', 'cancelled'].map((s) => cardForfeitsBonusMoney(as(s))), [false, false, true, true])
    assert.deepEqual(['active', 'completed', 'expired', 'cancelled'].map((s) => cardHasEnded(as(s))), [false, true, true, true])
    assert.equal(cardForfeitsBonusMoney(null), false)
    assert.equal(cardHasEnded(null), false)
  })
})

describe('forfeiting the money', () => {
  for (const status of ['expired', 'cancelled']) {
    test(`a card that was ${status}: one ledger_entries note, type void, amount 0, balance unchanged; no wallet write`, async () => {
      const { tx, statements } = world([{ id: 51, status }])
      const forfeited = await forfeitBonusMoneyIfCardClosed(tx, {
        userId: USER, tenant: TENANT, bonusAwardId: 51, amount: 180, betRef: 'matka:b1', domain: 'matka', kind: 'win',
        meta: { betId: 'b1' },
      })
      assert.equal(forfeited, true)
      const [note, ...more] = writes(statements)
      assert.equal(more.length, 0, writes(statements).map((s) => s.flat).join(' | '))
      assert.match(note.flat, /^insert into "ledger_entries"/)
      const v = insertedValues(note)
      assert.deepEqual([v.tenant, v.wallet_id, v.type, v.amount, v.balance_before, v.balance_after], [TENANT, 900, 'void', '0', '35.50', '35.50'])
      const meta = metaOf(note)
      assert.equal(meta.type, BONUS_WIN_FORFEITED_META_TYPE)
      assert.deepEqual(
        [meta.kind, meta.reason, meta.betRef, meta.bonusAwardId, meta.forfeitedAmount, meta.walletType, meta.domain, meta.betId],
        ['win', 'card_ended', 'matka:b1', 51, '180.00', 'bonus', 'matka', 'b1'],
      )
    })
  }

  for (const status of ['active', 'completed']) {
    test(`a card that is ${status}: nothing is written and the caller pays as before`, async () => {
      const { tx, statements } = world([{ id: 51, status }])
      const forfeited = await forfeitBonusMoneyIfCardClosed(tx, {
        userId: USER, tenant: TENANT, bonusAwardId: 51, amount: 180, betRef: 'matka:b1', domain: 'matka', kind: 'win',
      })
      assert.equal(forfeited, false)
      assert.equal(writes(statements).length, 0)
    })
  }

  test('a card the bet names that no longer exists: nothing is written and the caller pays as before', async () => {
    const { tx, statements } = world([])
    assert.equal(await forfeitBonusMoneyIfCardClosed(tx, { userId: USER, tenant: TENANT, bonusAwardId: 51, amount: 180, betRef: 'matka:b1', domain: 'matka', kind: 'win' }), false)
    assert.equal(writes(statements).length, 0)
  })

  test('no card covered the bet (a manual bonus-wallet credit, money from before cards): paid as before', async () => {
    const { tx, statements } = world([])
    assert.equal(await forfeitBonusMoneyIfCardClosed(tx, { userId: USER, tenant: TENANT, placedAt: '2026-12-12T09:00:00Z', amount: '25', betRef: 'casino:gap:b9', domain: 'casino', kind: 'win' }), false)
    assert.equal(writes(statements).length, 0)
  })

  test('no card named and no placement time: no card is looked up, paid as before', async () => {
    const { tx, statements } = world([{ id: 60, status: 'expired' }])
    assert.equal(await forfeitBonusMoneyIfCardClosed(tx, { userId: USER, tenant: TENANT, amount: '25', betRef: 'casino:gap:b9', domain: 'casino', kind: 'win' }), false)
    assert.equal(writes(statements).length, 0)
    assert.equal(statements.filter((s) => s.flat.includes('from "bonus_awards"')).length, 0)
  })

  test('a refund of a bonus-wallet stake is recorded as kind refund', async () => {
    const { tx, statements } = world([{ id: 60, status: 'cancelled' }])
    assert.equal(await forfeitBonusMoneyIfCardClosed(tx, { userId: USER, tenant: TENANT, placedAt: '2026-12-12T09:00:00Z', amount: '25', betRef: 'casino:gap:b9', domain: 'casino', kind: 'refund' }), true)
    const [note] = writes(statements)
    assert.deepEqual([metaOf(note).kind, metaOf(note).forfeitedAmount, metaOf(note).bonusAwardId], ['refund', '25.00', 60])
  })

  test('the wallet row is locked before the card is read, so the expiry job cannot close the card in between', async () => {
    const { tx, statements } = world([{ id: 51, status: 'active' }])
    await forfeitBonusMoneyIfCardClosed(tx, { userId: USER, tenant: TENANT, bonusAwardId: 51, amount: 180, betRef: 'matka:b1', domain: 'matka', kind: 'win' })
    const lock = statements.findIndex((s) => s.flat.includes('from "wallets"') && s.flat.endsWith('for update'))
    const card = statements.findIndex((s) => s.flat.includes('from "bonus_awards"'))
    assert.ok(lock >= 0, 'the wallet row was not locked')
    assert.ok(lock < card, 'the card was read before the wallet lock')
  })

  test('nothing to forfeit (0): no read, nothing written, the caller goes on as before', async () => {
    const { tx, statements } = world([])
    assert.equal(await forfeitBonusMoneyIfCardClosed(tx, { userId: USER, tenant: TENANT, amount: 0, betRef: 'casino:gap:b9', domain: 'casino', kind: 'win' }), false)
    assert.equal(statements.length, 0)
  })
})

describe('a re-declared win the bet already holds (never pay twice)', () => {
  test('the note says the win was already paid before the result rollback; nothing moves', async () => {
    const { tx, statements } = world([])
    await recordForfeitedBonusMoney(tx, {
      userId: USER, tenant: TENANT, bonusAwardId: 51, amount: '90', betRef: 'matka:b1', domain: 'matka', kind: 'win', reason: 'already_paid', awardId: 51,
    })
    const [note, ...more] = writes(statements)
    assert.equal(more.length, 0)
    const v = insertedValues(note)
    assert.deepEqual([v.type, v.amount, v.balance_before, v.balance_after], ['void', '0', '35.50', '35.50'])
    const meta = metaOf(note)
    assert.deepEqual([meta.type, meta.kind, meta.reason, meta.forfeitedAmount, meta.bonusAwardId], [BONUS_WIN_FORFEITED_META_TYPE, 'win', 'already_paid', '90.00', 51])
    assert.match(String(meta.remark), /already paid/i)
  })
})
