/**
 * A campaign's usagePerPlayer counts only the cards still in play (owner, 2026-12-12). A card that was cancelled
 * (switched away, forfeited, or cancelled because another card of the same deposit was chosen) or that expired no
 * longer uses up the campaign: before this, one such card blocked the campaign for that player for good, which
 * reads as "I deposited and got no bonus". numberOfPlayers and the daily-first-deposit day check are unchanged.
 *
 * No database: a drizzle pg-proxy holds the player's earlier cards of the campaign and applies the status filter
 * the eligibility query asks for.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { checkUserEligibility } from './bonusService.js'
import { has, sqlFake, type Statement } from './__tests__/sqlFake.js'

const USER = 4801
const TENANT = 'usage-limit-test'
const STATUSES = ['pending', 'active', 'completed', 'expired', 'cancelled']

/** The statuses a bonus_awards read leaves out with `"status" not in (...)`. */
const excludedStatuses = (s: Statement) =>
  s.flat.includes('"status" not in') ? s.params.filter((p) => typeof p === 'string' && STATUSES.includes(p)) : []

function playerWithCards(statuses: string[]) {
  const cards = statuses.map((status, i) => ({ id: 100 + i, campaign_id: 7, user_id: USER, status }))
  return sqlFake([
    { match: has('from "users"'), rows: [{ bonus_allowed: true }] },
    {
      match: has('from "bonus_awards"'),
      rows: (s) => {
        const left = excludedStatuses(s)
        return cards.filter((c) => !left.includes(c.status))
      },
    },
  ])
}

const campaign = (over: Record<string, unknown>) =>
  ({ id: 7, tenant: TENANT, type: 'deposit', status: 'active', rulesJson: null, usagePerPlayer: null, numberOfPlayers: null, ...over }) as any

describe('usagePerPlayer counts only the cards still in play', () => {
  test('a cancelled and an expired card do not use up a once-per-player campaign', async () => {
    const { tx } = playerWithCards(['cancelled', 'expired'])
    const result = await checkUserEligibility(USER, TENANT, campaign({ usagePerPlayer: 1 }), tx)
    assert.deepEqual(result, { eligible: true })
  })

  for (const status of ['pending', 'active', 'completed']) {
    test(`a ${status} card still uses it up`, async () => {
      const { tx } = playerWithCards([status, 'cancelled'])
      const result = await checkUserEligibility(USER, TENANT, campaign({ usagePerPlayer: 1 }), tx)
      assert.deepEqual(result, { eligible: false, reason: 'Usage limit reached' })
    })
  }

  test('a limit of 2 with one completed and one cancelled card leaves one use', async () => {
    const { tx } = playerWithCards(['completed', 'cancelled'])
    const result = await checkUserEligibility(USER, TENANT, campaign({ usagePerPlayer: 2 }), tx)
    assert.deepEqual(result, { eligible: true })
  })

  test('numberOfPlayers still counts every card, cancelled ones included (unchanged)', async () => {
    const { tx, statements } = playerWithCards(['cancelled'])
    const result = await checkUserEligibility(USER, TENANT, campaign({ numberOfPlayers: 1 }), tx)
    assert.deepEqual(result, { eligible: false, reason: 'Campaign player limit reached' })
    assert.equal(statements.some((s) => s.flat.includes('"status" not in')), false, 'numberOfPlayers must not filter by status')
  })
})
