/**
 * Which switch an agent's referral link follows (owner, 2026-12-12). Signup through an agent's link follows the
 * agents switch (an agent link with agents off is a plain signup), so the link itself, on the agent's Invite
 * Players page and on its admin profile, follows the agents switch as well: referrals off leaves it working,
 * agents off refuses it. A player's referral link still follows the referrals switch.
 *
 * These fields decide by identity (an agent's own link, an admin by role name), so the permission marker alone
 * would not reach them; each checks the switch itself.
 *
 * No database: every `db` method throws a known error, so "got past the switch" shows as that error.
 */
import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { db, pool } from '@src/db/client.js'
import { withModulesOff, type AdminModule } from '@shared/access/adminModules.js'
import { referralsResolvers } from '../resolvers/index.js'

const NO_DB = 'real database access is not allowed in this test'
const METHODS = ['select', 'insert', 'update', 'delete', 'execute', 'transaction'] as const
const originals: Record<string, unknown> = {}

before(() => {
  for (const m of METHODS) originals[m] = (db as any)[m]
})
beforeEach(() => {
  for (const m of METHODS) {
    ;(db as any)[m] = () => {
      throw new Error(NO_DB)
    }
  }
})
after(async () => {
  for (const [m, f] of Object.entries(originals)) (db as any)[m] = f
  await pool.end().catch(() => {})
})

const AGENT = '44444444-4444-4444-8444-444444444444'
const REFERRALS_OFF = 'Referrals are switched off for this site.'
const AGENTS_OFF = 'Agents are switched off for this site.'

const agent = (off: AdminModule[]) => ({
  tenant: 'wl-ref-off',
  whitelabel: { id: 'wl-ref-off' },
  user: { sub: AGENT, type: 'agent', agentId: AGENT, roles: [] },
  permissions: withModulesOff([], off),
  modulesOff: off,
})
/** A Whitelabel Admin holding the referral program and the agent profile pages. */
const wlAdmin = (off: AdminModule[]) => ({
  tenant: 'wl-ref-off',
  whitelabel: { id: 'wl-ref-off' },
  user: { sub: '7', type: 'admin', roles: ['Whitelabel Admin'] },
  permissions: withModulesOff(
    [
      { domain: 'referrals.program', actions: ['view'] },
      { domain: 'agents.profile', actions: ['view'] },
    ],
    off
  ),
  modulesOff: off,
})
const at = (root: string, fieldName: string) => ({ parentType: { name: root }, fieldName })
const Q = () => referralsResolvers.Query as any
const M = () => referralsResolvers.Mutation as any

/** Runs a resolver and returns how it ended: 'data' when it got past every gate, else the refusal's message. */
async function outcome(run: () => unknown): Promise<string> {
  try {
    await run()
    return 'data'
  } catch (e: any) {
    const message = String(e?.message ?? e)
    return message.includes(NO_DB) ? 'data' : message
  }
}

describe("an agent's link while referrals are off (agents on)", () => {
  it("the agent's own link is read", async () => {
    assert.equal(await outcome(() => Q().agentReferralLink(null, {}, agent(['referrals']), at('Query', 'agentReferralLink'))), 'data')
  })

  it('a whitelabel admin reads an agent\'s link from its profile', async () => {
    assert.equal(
      await outcome(() => Q().agentReferralLink(null, { agentId: AGENT }, wlAdmin(['referrals']), at('Query', 'agentReferralLink'))),
      'data'
    )
  })

  it('the agent generates its own link', async () => {
    assert.equal(
      await outcome(() => M().generateReferralLink(null, { agentId: AGENT }, agent(['referrals']), at('Mutation', 'generateReferralLink'))),
      'data'
    )
  })

  it("a whitelabel admin generates an agent's link from its profile", async () => {
    assert.equal(
      await outcome(() => M().generateReferralLink(null, { agentId: AGENT }, wlAdmin(['referrals']), at('Mutation', 'generateReferralLink'))),
      'data'
    )
  })

  it("an agent reads its own link through referralLink too", async () => {
    assert.equal(await outcome(() => Q().referralLink(null, { agentId: AGENT }, agent(['referrals']), at('Query', 'referralLink'))), 'data')
  })

  it("a player's link stays refused", async () => {
    const refused = await outcome(() =>
      M().generateReferralLink(null, { userId: '5' }, wlAdmin(['referrals']), at('Mutation', 'generateReferralLink'))
    )
    assert.notEqual(refused, 'data', "a player's referral link was generated while referrals are off")
  })
})

describe("an agent's link while agents are off (referrals on)", () => {
  it("a whitelabel admin's role name no longer opens agentReferralLink", async () => {
    assert.equal(
      await outcome(() => Q().agentReferralLink(null, { agentId: AGENT }, wlAdmin(['agents']), at('Query', 'agentReferralLink'))),
      AGENTS_OFF
    )
  })

  it("a whitelabel admin cannot generate an agent's link, even holding the referral program", async () => {
    assert.equal(
      await outcome(() => M().generateReferralLink(null, { agentId: AGENT }, wlAdmin(['agents']), at('Mutation', 'generateReferralLink'))),
      AGENTS_OFF
    )
  })

  it("a player's link is still generated", async () => {
    assert.equal(
      await outcome(() => M().generateReferralLink(null, { userId: '5' }, wlAdmin(['agents']), at('Mutation', 'generateReferralLink'))),
      'data'
    )
  })
})

describe('with both on', () => {
  it("an admin without the referral program still generates an agent's link only with the agent profile page", async () => {
    const noProfile = { ...wlAdmin([]), permissions: [{ domain: 'players', actions: ['view'] }] }
    assert.match(
      await outcome(() => M().generateReferralLink(null, { agentId: AGENT }, noProfile, at('Mutation', 'generateReferralLink'))),
      /Forbidden/
    )
  })
})

describe('the referrals switch message is unchanged for the referral program itself', () => {
  it('referralLink for an admin is refused while referrals are off', async () => {
    assert.equal(
      await outcome(() => Q().referralLink(null, { userId: '5' }, wlAdmin(['referrals']), at('Query', 'referralLink'))),
      REFERRALS_OFF
    )
  })
})
