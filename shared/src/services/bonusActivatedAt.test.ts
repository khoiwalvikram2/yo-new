/**
 * The player's bonus page shows, for a deposit, which card the player activated (its amount goes in the deposit's
 * history row), so the server records when a card was activated: bonus_awards.activated_at (migration 0025).
 * Activating a card (instant cash, which completes at once, included) or switching to it stamps activated_at in the
 * same statement that moves the card out of pending. The card a switch replaces keeps its own activated_at.
 *
 * No database: a drizzle pg-proxy answers the reads and records every statement.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { activateBonusAwardCore } from './bonusAwardActivation.js'
import { switchBonusAwardCore } from './bonusAwardSwitch.js'
import { has, sqlFake, type Statement } from './__tests__/sqlFake.js'

const USER = 4811
const CARD = 41

function world(opts: { distribution?: string; active?: Record<string, unknown>[] } = {}) {
  const fake = sqlFake([
    { match: has('from "users"'), rows: [{ player_type: 'REGULAR', bonus_allowed: true }] },
    { match: has('from "wallets"', 'for update'), rows: [{ id: 900, cash: '1000', bonus: '0', exposure: '0' }] },
    { match: has('from "bonus_awards"', 'for update'), rows: [{ id: CARD, status: 'pending', deposit_ref: null }] },
    {
      match: has('from "bonus_awards"', 'inner join "bonus_campaigns"'),
      rows: [{
        id: CARD, status: 'pending', campaign_id: 3, amount: '100', currency: 'INR', awarded_at: null,
        first_deposit_required: false, first_deposit_unlocked: false,
        // Wagering to do: a Roll Over card with none completes on activation (bonusZeroWagering.test.ts).
        distribution_type: opts.distribution ?? 'roll_over', expiry_bonus_days: null, wagering_req: '500',
      }],
    },
    { match: (s) => has('from "bonus_awards"')(s) && s.params.includes('active'), rows: opts.active ?? [] },
  ])
  const deps = {
    userId: USER,
    tenant: 'default',
    db: fake.db as any,
    ensureWallet: async () => ({ id: 900, cash: '1000', bonus: '0', exposure: '0' }),
    getWhitelabelCurrency: async () => 'INR',
  }
  return { ...fake, deps }
}

const cardSetTo = (status: string, id: number) => (s: Statement) =>
  s.flat.startsWith('update "bonus_awards"') && s.params.includes(status) && s.params.includes(id)

function assertStampsActivatedAt(statements: Statement[], status: string, id: number) {
  const update = statements.find(cardSetTo(status, id))
  assert.ok(update, `the card is set ${status}`)
  const m = /"activated_at" = \$(\d+)/.exec(update.flat)
  assert.ok(m, `the update that sets the card ${status} stamps activated_at: ${update.flat}`)
  const stamped = new Date(String(update.params[Number(m[1]) - 1]))
  assert.ok(Math.abs(Date.now() - stamped.getTime()) < 60_000, `activated_at is now: ${String(update.params[Number(m[1]) - 1])}`)
}

describe('activated_at', () => {
  test('activating a roll-over card stamps it when the card becomes active', async () => {
    const w = world()
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    assertStampsActivatedAt(w.statements, 'active', CARD)
  })

  test('activating an instant cash card stamps it when the card completes', async () => {
    const w = world({ distribution: 'instant_cash' })
    assert.deepEqual(await activateBonusAwardCore({ ...w.deps, bonusId: CARD }), { kind: 'success' })
    assertStampsActivatedAt(w.statements, 'completed', CARD)
  })

  test('switching stamps the new card; the replaced card is cancelled without a new activated_at', async () => {
    const w = world({ active: [{ id: 50, amount: '200', currency: 'INR', campaign_id: 4 }] })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    assertStampsActivatedAt(w.statements, 'active', CARD)
    const old = w.statements.find(cardSetTo('cancelled', 50))
    assert.ok(old)
    assert.doesNotMatch(old.flat, /"activated_at"/)
  })

  test('switching to an instant cash card stamps it when the card completes', async () => {
    const w = world({ distribution: 'instant_cash' })
    await switchBonusAwardCore({ ...w.deps, newBonusId: CARD })
    assertStampsActivatedAt(w.statements, 'completed', CARD)
  })
})
