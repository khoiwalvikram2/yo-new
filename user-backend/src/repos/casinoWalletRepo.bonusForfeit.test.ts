/**
 * creditCasinoPayout: a casino win or refund goes back into the wallet the stake came from, except bonus-wallet money
 * whose bonus card expired or was forfeited (owner 2026-12-12, bonusLateWin.ts): that goes to no wallet and a ledger
 * note (meta.type 'bonus_win_forfeited') records it. Cash and referral-bonus money, and bonus money of a card that is
 * active or completed, or that no card funded, are credited exactly as creditWalletForCasino always did.
 *
 * No database: the shared drizzle pg-proxy fake answers the reads and records every statement.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { has, insertedValues, sqlFake, type Statement } from '@shared/services/__tests__/sqlFake.js'
import { creditCasinoPayout } from './casinoWalletRepo.js'

const WALLET = { id: 31, tenant: 'wl', user_id: 7, currency: 'INR', cash: '100', bonus: '40', exposure: '0', referral_bonus: '0', referral_balance: '0' }

function world(cardStatus: string | null) {
  return sqlFake([
    { match: has('select', 'from "bonus_awards"'), rows: cardStatus ? [{ id: 51, status: cardStatus }] : [] },
    { match: has('select', 'from "wallets"'), rows: [WALLET] },
    { match: (s) => s.flat.startsWith('select id from wallets'), rows: [{ id: WALLET.id }] },
  ])
}
const writes = (st: Statement[]) => st.filter((s) => /^(insert|update|delete) /.test(s.flat))
const META = { type: 'casino_win' as const, transactionId: 'tx-1', roundId: 'r-1' }
const BET = { betRef: 'casino:gap:b1', bonusAwardId: 51, placedAt: '2026-12-12T10:00:00Z', kind: 'win' as const, provider: 'gapcasino' }

describe('creditCasinoPayout', () => {
  for (const status of ['expired', 'cancelled']) {
    test(`bonus money of a card that was ${status}: nothing is credited, one forfeit note is written`, async () => {
      const { tx, statements } = world(status)
      const out = await creditCasinoPayout(tx, 7, 'wl', 25, 'bonus', META, BET)
      assert.equal(out.credited, false)
      const [note, ...more] = writes(statements)
      assert.equal(more.length, 0, writes(statements).map((s) => s.flat).join(' | '))
      assert.match(note.flat, /^insert into "ledger_entries"/)
      const meta = insertedValues(note).meta as any
      const m = typeof meta === 'string' ? JSON.parse(meta) : meta
      assert.deepEqual([m.type, m.kind, m.betRef, m.bonusAwardId, m.forfeitedAmount, m.transactionId, m.provider], ['bonus_win_forfeited', 'win', 'casino:gap:b1', 51, '25.00', 'tx-1', 'gapcasino'])
    })
  }

  for (const status of ['active', 'completed', null]) {
    test(`bonus money of ${status ? `a card that is ${status}` : 'a bet no card funded'} is credited as before`, async () => {
      const { tx, statements } = world(status)
      const out = await creditCasinoPayout(tx, 7, 'wl', 25, 'bonus', META, BET)
      assert.equal(out.credited, true)
      assert.ok(writes(statements).some((s) => s.flat.startsWith('update "wallets"')), 'the bonus wallet was not credited')
      assert.equal(writes(statements).filter((s) => s.flat.startsWith('insert into "ledger_entries"') && s.params.includes('void')).length, 0, 'a forfeit note was written')
    })
  }

  test('cash money never looks at a card', async () => {
    const { tx, statements } = world(null)
    const out = await creditCasinoPayout(tx, 7, 'wl', 25, 'cash', META, BET)
    assert.equal(out.credited, true)
    assert.equal(statements.filter((s) => s.flat.includes('from "bonus_awards"')).length, 0)
  })
})
