/**
 * One active bonus at a time, race-safe (owner, 2026-12-12).
 *
 * Two activations of cards of different deposits at the same moment could both succeed: each checked "no other
 * active card" before its transaction, saw none, and went on. The activation and switch cores (player and admin
 * alike) now serialize per player: the first statement of their transaction locks the player's wallet row (FOR
 * UPDATE, the lowest-id row of the tenant, as adjustWalletDb and the expiry job pick it), and only then read the
 * player's active card. A second claim waits for the first to commit and then sees its card.
 *
 *  - activate: the active card is re-checked under the lock; one found there refuses the claim with the usual
 *    message and the transaction rolls back with nothing moved.
 *  - switch: the card to cancel is the one active under the lock (not one read earlier), so two switches at once
 *    leave exactly one active card.
 *  - the wallet balances the claim writes from are the locked row's, not a read made before the lock.
 *
 * The lock order is wallet, then cards: the order the bet paths, the expiry job and the main-wallet release take.
 *
 * No database: a drizzle pg-proxy (sqlFake) answers the reads and records every statement. The race itself, against
 * real Postgres on a warm pool, is in user-backend/src/repos/bonusActivationHygiene.integration.test.ts.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { BONUS_ACTIVATION_ALREADY_ACTIVE_MESSAGE, activateBonusAwardCore } from './bonusAwardActivation.js'
import { switchBonusAwardCore } from './bonusAwardSwitch.js'
import { has, sqlFake, type Statement } from './__tests__/sqlFake.js'

const USER = 4831
const TENANT = 'default'
const CARD = 92

const isWalletLock = (s: Statement) => has('select', 'from "wallets"', 'for update')(s)
const isActiveRead = (s: Statement) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"') && s.params.includes('active')
const isDepositLock = (s: Statement) => has('select', 'from "bonus_awards"', 'for update')(s)
const movesMoney = (s: Statement) =>
  s.flat.startsWith('update "wallets"') || s.flat.startsWith('insert into "ledger_entries"') || s.flat.startsWith('insert into "wallet_ledger"')
function setValue(s: Statement, column: string): unknown {
  const m = new RegExp(`"${column}" = \\$(\\d+)`).exec(s.flat)
  return m ? s.params[Number(m[1]) - 1] : undefined
}

function transactionOf(statements: Statement[]): { tx: Statement[]; end: string } {
  const begin = statements.findIndex((s) => s.flat === 'begin')
  assert.notEqual(begin, -1, 'no transaction ran')
  const end = statements.findIndex((s, i) => i > begin && (s.flat === 'commit' || s.flat === 'rollback'))
  return { tx: statements.slice(begin + 1, end), end: statements[end].flat }
}

/**
 * The player's active card as a read sees it before the wallet lock is taken (`before`) and under it (`underLock`):
 * a race is the other claim committing its card in between.
 */
function world(o: {
  before: Record<string, unknown>[]
  underLock?: Record<string, unknown>[]
  lockedWallet?: Record<string, unknown>
  staleWallet?: Record<string, unknown>
}) {
  let locked = false
  const fake = sqlFake([
    { match: has('from "users"'), rows: [{ player_type: 'REGULAR', bonus_allowed: true }] },
    {
      match: isWalletLock,
      rows: () => {
        locked = true
        return [{ id: 900, cash: '1000', bonus: '30', exposure: '0', ...o.lockedWallet }]
      },
    },
    { match: isDepositLock, rows: [{ id: CARD, status: 'pending', deposit_ref: 'dr:2' }] },
    {
      match: has('from "bonus_awards"', 'inner join "bonus_campaigns"'),
      rows: [{
        id: CARD, status: 'pending', campaign_id: 61, amount: '100', currency: 'INR', awarded_at: null,
        first_deposit_required: false, first_deposit_unlocked: false, distribution_type: 'roll_over',
        expiry_bonus_days: null, wagering_wallet: null, wagering_req: '500',
      }],
    },
    { match: isActiveRead, rows: () => (locked ? o.underLock ?? o.before : o.before) },
  ])
  const deps = {
    userId: USER,
    tenant: TENANT,
    db: fake.db as any,
    // A read made before the lock: stale by the time the claim writes.
    ensureWallet: async () => ({ id: 900, cash: '1000', bonus: '75', exposure: '0', ...o.staleWallet }),
    getWhitelabelCurrency: async () => 'INR',
  }
  return { ...fake, deps }
}

describe('activating serializes per player', () => {
  test('the transaction locks the player\'s wallet row first, then re-checks the active card, then locks the deposit\'s cards', async () => {
    const w = world({ before: [] })
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    const { tx, end } = transactionOf(w.statements)
    assert.equal(end, 'commit')
    assert.ok(isWalletLock(tx[0]), `the first statement locks the wallet; got: ${tx[0]?.flat}`)
    for (const p of [USER, TENANT]) assert.ok(tx[0].params.includes(p), `the lock is the player's wallet of the tenant (${String(p)})`)
    assert.match(tx[0].flat, /order by "wallets"."id"/, 'the lowest-id wallet row, as adjustWalletDb and the expiry job lock it')
    const active = tx.findIndex(isActiveRead)
    const deposit = tx.findIndex(isDepositLock)
    assert.ok(active > 0, 'the active card is read again under the lock')
    assert.ok(deposit > active, 'before the deposit\'s cards are locked')
  })

  test('an active card that appears under the lock refuses the claim and rolls back with nothing moved', async () => {
    // Before the lock: no active card. Under it: the card another claim just activated.
    const w = world({ before: [], underLock: [{ id: 77 }] })
    await assert.rejects(activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { message: BONUS_ACTIVATION_ALREADY_ACTIVE_MESSAGE })
    const { tx, end } = transactionOf(w.statements)
    assert.equal(end, 'rollback')
    assert.equal(tx.filter(movesMoney).length, 0, 'nothing credited')
    assert.equal(tx.filter((s) => s.flat.startsWith('update "bonus_awards"')).length, 0, 'no card changed')
  })

  test('the bonus credit is computed from the locked wallet row, not from a read made before the lock', async () => {
    const w = world({ before: [], lockedWallet: { bonus: '30' }, staleWallet: { bonus: '75' } })
    await activateBonusAwardCore({ ...w.deps, bonusId: CARD })
    const [write] = w.statements.filter((s) => s.flat.startsWith('update "wallets"'))
    assert.equal(Number(setValue(write, 'bonus')), 130, '30 locked + 100, not 75 + 100')
  })
})

describe('switching serializes per player', () => {
  const activeRow = (id: number) => ({ id, amount: '200', currency: 'INR', campaign_id: 4, wagering_wallet: null })

  test('the card cancelled is the one active under the lock, read after the wallet lock', async () => {
    // Before the lock: card 50. Under the lock: card 60, which another switch made active meanwhile.
    const w = world({ before: [activeRow(50)], underLock: [activeRow(60)] })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    const { tx, end } = transactionOf(w.statements)
    assert.equal(end, 'commit')
    assert.ok(isWalletLock(tx[0]), `the first statement locks the wallet; got: ${tx[0]?.flat}`)
    const read = tx.findIndex(isActiveRead)
    assert.ok(read > 0, 'the active card is read under the lock')
    const cancels = tx.filter((s) => s.flat.startsWith('update "bonus_awards"') && setValue(s, 'status') === 'cancelled' && !s.flat.includes('"deposit_ref"'))
    assert.equal(cancels.length, 1)
    assert.ok(cancels[0].params.includes(60) && !cancels[0].params.includes(50), 'the card active under the lock is cancelled')
  })

  test('the forfeit takes the locked bonus balance', async () => {
    const w = world({ before: [activeRow(60)], lockedWallet: { bonus: '120' }, staleWallet: { bonus: '75' } })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    const { tx } = transactionOf(w.statements)
    const [zero, credit] = tx.filter((s) => s.flat.startsWith('update "wallets"'))
    assert.equal(setValue(zero, 'bonus'), '0')
    const debit = tx.find((s) => s.flat.startsWith('insert into "ledger_entries"'))!
    assert.ok(debit.params.includes('120'), 'the 120 locked, not the 75 read before the lock')
    assert.equal(Number(setValue(credit, 'bonus')), 100)
  })
})
