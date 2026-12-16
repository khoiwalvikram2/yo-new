/**
 * One deposit can give several bonus cards; the player keeps one (owner, 2026-12-12). Activating a card (instant
 * cash included) or switching to it cancels, in the same transaction, every other card of the same deposit that is
 * still pending (bonus_awards.deposit_ref). A card no deposit created (deposit_ref null) has no siblings.
 *
 * Two claims of cards of one deposit at once must not give the player both: the claim locks the deposit's cards
 * (in id order) before anything changes (right after the player's wallet row, bonusOneActiveCard.test.ts) and checks
 * its card is still pending under that lock, so the
 * second claim finds its card cancelled by the first and is refused with nothing credited. A deposit one of whose
 * cards was taken before this change (a legacy group from migration 0024) gives no second card.
 *
 * No database: a drizzle pg-proxy answers the reads and records every statement, with begin / commit / rollback
 * marking the transaction. The same rules against real Postgres, and the race itself, are in
 * user-backend/src/repos/bonusOneCardPerDeposit.integration.test.ts.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { activateBonusAwardCore } from './bonusAwardActivation.js'
import { switchBonusAwardCore } from './bonusAwardSwitch.js'
import { has, sqlFake, type Statement } from './__tests__/sqlFake.js'

const USER = 4803
const CARD = 11
const NOT_PENDING = 'Bonus not found or not in pending status'
const ALREADY_TAKEN = 'A bonus of this deposit was already taken'
const SIBLING_REMARK = 'Another bonus of the same deposit was chosen'

type Lockable = { id: number; status: string; deposit_ref: string | null }
const card = (id: number, status: string, ref: string | null): Lockable => ({ id, status, deposit_ref: ref })

function world(opts: { lock: Lockable[]; distribution?: string; active?: Record<string, unknown>[] }) {
  const fake = sqlFake([
    { match: has('from "users"'), rows: [{ player_type: 'REGULAR', bonus_allowed: true }] },
    // The player's wallet row, locked first by every claim (one claim per player at a time).
    { match: has('from "wallets"', 'for update'), rows: [{ id: 900, cash: '1000', bonus: '200', exposure: '0' }] },
    { match: has('from "bonus_awards"', 'for update'), rows: opts.lock },
    {
      match: has('from "bonus_awards"', 'inner join "bonus_campaigns"'),
      rows: [{
        id: CARD, status: 'pending', campaign_id: 3, amount: '100', currency: 'INR', awarded_at: null,
        first_deposit_required: false, first_deposit_unlocked: false,
        // Wagering to do: a Roll Over card with none is released on activation (bonusZeroWagering.test.ts).
        distribution_type: opts.distribution ?? 'roll_over', expiry_bonus_days: null, wagering_req: '500',
      }],
    },
    // The player's active card, if any (read before the transaction, and again under the wallet lock).
    { match: (s) => has('from "bonus_awards"')(s) && s.params.includes('active'), rows: opts.active ?? [] },
  ])
  const deps = {
    userId: USER,
    tenant: 'default',
    db: fake.db as any,
    ensureWallet: async () => ({ id: 900, cash: '1000', bonus: '200', exposure: '0' }),
    getWhitelabelCurrency: async () => 'INR',
  }
  return { ...fake, deps }
}

/** The statements run inside the transaction, in order. */
function inTransaction(statements: Statement[]): Statement[] {
  const begin = statements.findIndex((s) => s.flat === 'begin')
  assert.notEqual(begin, -1, 'no transaction ran')
  const end = statements.findIndex((s, i) => i > begin && (s.flat === 'commit' || s.flat === 'rollback'))
  return statements.slice(begin + 1, end)
}

const isLock = (s: Statement) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"') && s.flat.includes('for update')
const isSiblingCancel = (s: Statement) =>
  s.flat.startsWith('update "bonus_awards"') && s.params.includes('cancelled') && s.params.includes(SIBLING_REMARK)
const movesMoney = (s: Statement) => s.flat.startsWith('update "wallets"') || s.flat.startsWith('insert into "ledger_entries"') || s.flat.startsWith('insert into "wallet_ledger"')
const cardSetTo = (status: string, id: number) => (s: Statement) =>
  s.flat.startsWith('update "bonus_awards"') && s.params.includes(status) && s.params.includes(id) && !s.params.includes(SIBLING_REMARK)

const isWalletLock = (s: Statement) => s.flat.startsWith('select') && s.flat.includes('from "wallets"') && s.flat.includes('for update')
const changes = (s: Statement) => s.flat.startsWith('update ') || s.flat.startsWith('insert ')

function assertLockedFirst(tx: Statement[]) {
  assert.ok(tx.length > 0 && isWalletLock(tx[0]), `the transaction must start by locking the player's wallet row; it started with: ${tx[0]?.flat}`)
  const lock = tx.findIndex(isLock)
  const firstChange = tx.findIndex(changes)
  assert.ok(lock > 0 && (firstChange === -1 || lock < firstChange), 'the deposit\'s cards are locked before anything changes')
  assert.match(tx[lock].flat, /order by "bonus_awards"."id"/, 'cards are locked in id order, so two claims cannot deadlock')
  assert.ok(tx[lock].params.includes(CARD) && tx[lock].params.includes(USER))
}

function assertSiblingsCancelled(tx: Statement[], ref: string) {
  const cancels = tx.filter(isSiblingCancel)
  assert.equal(cancels.length, 1, 'the deposit\'s other pending cards are cancelled once, inside the transaction')
  const [cancel] = cancels
  assert.match(cancel.flat, /"deposit_ref" = \$\d+/)
  assert.match(cancel.flat, /"id" <> \$\d+/)
  assert.match(cancel.flat, /"status" = \$\d+/)
  for (const p of [ref, CARD, USER, 'pending']) assert.ok(cancel.params.includes(p), `the cancel is scoped by ${String(p)}`)
}

describe('activating a card of a deposit', () => {
  test('locks the deposit\'s cards first, then cancels its other pending cards in the same transaction', async () => {
    const w = world({ lock: [card(CARD, 'pending', 'dr:77'), card(12, 'pending', 'dr:77'), card(13, 'pending', 'dr:77')] })
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    const tx = inTransaction(w.statements)
    assertLockedFirst(tx)
    assertSiblingsCancelled(tx, 'dr:77')
    assert.ok(tx.some(cardSetTo('active', CARD)), 'the chosen card is activated')
  })

  test('an instant cash card cancels its siblings too', async () => {
    const w = world({ distribution: 'instant_cash', lock: [card(CARD, 'pending', 'wlp:4'), card(12, 'pending', 'wlp:4')] })
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    const tx = inTransaction(w.statements)
    assertLockedFirst(tx)
    assertSiblingsCancelled(tx, 'wlp:4')
    assert.ok(tx.some(cardSetTo('completed', CARD)), 'the instant cash card is completed')
  })

  test('a card no deposit created has no siblings: no other card is touched', async () => {
    const w = world({ lock: [card(CARD, 'pending', null)] })
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    const tx = inTransaction(w.statements)
    assertLockedFirst(tx)
    assert.equal(tx.filter((s) => s.flat.startsWith('update "bonus_awards"') && s.params.includes('cancelled')).length, 0)
  })

  test('a card a sibling\'s claim cancelled meanwhile is refused, with nothing credited', async () => {
    const w = world({ lock: [card(CARD, 'cancelled', 'dr:77'), card(12, 'active', 'dr:77')] })
    await assert.rejects(activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { message: NOT_PENDING })
    const tx = inTransaction(w.statements)
    assert.equal(tx.filter(movesMoney).length, 0, 'no money moved')
    assert.equal(tx.filter((s) => s.flat.startsWith('update "bonus_awards"')).length, 0, 'no card changed')
    assert.ok(w.statements.some((s) => s.flat === 'rollback'))
  })

  test('a deposit one of whose cards was already taken (before this change) gives no second card', async () => {
    const w = world({ lock: [card(9, 'completed', 'legacy:9'), card(CARD, 'pending', 'legacy:9')] })
    await assert.rejects(activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { message: ALREADY_TAKEN })
    const tx = inTransaction(w.statements)
    assert.equal(tx.filter(movesMoney).length, 0, 'no money moved')
    assert.equal(tx.filter((s) => s.flat.startsWith('update "bonus_awards"')).length, 0, 'no card changed')
  })
})

describe('switching to a card of a deposit', () => {
  const OLD = { id: 50, amount: '200', currency: 'INR', campaign_id: 4 }

  test('cancels the old active card and the new card\'s pending siblings, in one transaction', async () => {
    const w = world({ active: [OLD], lock: [card(CARD, 'pending', 'dr:77'), card(12, 'pending', 'dr:77')] })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    const tx = inTransaction(w.statements)
    assertLockedFirst(tx)
    assertSiblingsCancelled(tx, 'dr:77')
    assert.ok(tx.some(cardSetTo('cancelled', OLD.id)), 'the old active card is cancelled')
    assert.ok(tx.some(cardSetTo('active', CARD)), 'the new card is activated')
  })

  test('switching between two cards of one legacy deposit is allowed: the old card is the one being replaced', async () => {
    const w = world({
      active: [{ ...OLD, id: 12 }],
      lock: [card(CARD, 'pending', 'legacy:9'), card(12, 'active', 'legacy:9'), card(13, 'pending', 'legacy:9')],
    })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    const tx = inTransaction(w.statements)
    assertSiblingsCancelled(tx, 'legacy:9')
    assert.ok(tx.some(cardSetTo('active', CARD)))
  })

  test('a card no longer pending under the lock is refused; the active card stays as it was', async () => {
    const w = world({ active: [OLD], lock: [card(CARD, 'cancelled', 'dr:77'), card(12, 'completed', 'dr:77')] })
    await assert.rejects(switchBonusAwardCore({ ...w.deps, newBonusId: CARD }), { message: NOT_PENDING })
    const tx = inTransaction(w.statements)
    assert.equal(tx.filter((s) => s.flat.startsWith('update "bonus_awards"')).length, 0, 'no card changed, the old one included')
    assert.equal(tx.filter(movesMoney).length, 0, 'no money moved')
  })
})
