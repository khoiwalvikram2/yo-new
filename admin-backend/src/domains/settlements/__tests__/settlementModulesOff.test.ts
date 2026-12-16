/**
 * Every settlement and commission field refuses while the whitelabel has agents switched off (owner, 2026-12-10),
 * the identity-decided ones included (an agent's own commission history, an admin's empty answer). No database.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { settlementsResolvers } from '../resolvers/index.js'

const OFF = { message: 'Agents are switched off for this site.' }
const staff = { tenant: 'wl-agents-off', user: { sub: '7', type: 'admin', roles: ['Whitelabel Admin'] }, permissions: [{ domain: 'settlements', actions: ['*'] }], modulesOff: ['agents'] }

describe('settlements while agents are switched off', () => {
  it('refuses every query and mutation', async () => {
    const fields = [...Object.entries(settlementsResolvers.Query), ...Object.entries(settlementsResolvers.Mutation)]
    assert.ok(fields.length > 20)
    for (const [name, fn] of fields) {
      await assert.rejects(Promise.resolve().then(() => (fn as any)(null, {}, staff, {})), OFF, name)
    }
  })

  it('answers as before when agents are on', async () => {
    // An admin asking for its own commission history (an agent's field) still gets the empty answer, not a refusal.
    const out = await (settlementsResolvers.Query as any).myCommissionSettlementHistory(null, {}, { ...staff, modulesOff: ['casino'] }, {})
    assert.deepEqual(out?.items ?? out, [])
  })
})
