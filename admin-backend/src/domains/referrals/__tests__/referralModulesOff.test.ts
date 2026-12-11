/**
 * The referral fields that decide by identity (an agent's own link, an admin by role name) refuse while the
 * whitelabel has referrals switched off (owner, 2026-12-10); the permission marker alone would not reach them.
 * No database: every call stops at the refusal.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { referralsResolvers } from '../resolvers/index.js'

const AGENT = '44444444-4444-4444-8444-444444444444'
const OFF = { message: 'Referrals are switched off for this site.' }
const agent = () => ({
  tenant: 'wl-ref-off',
  whitelabel: { id: 'wl-ref-off' },
  user: { sub: AGENT, type: 'agent', agentId: AGENT, roles: [] },
  permissions: [],
  modulesOff: ['referrals'],
})
const wlAdmin = () => ({
  tenant: 'wl-ref-off',
  whitelabel: { id: 'wl-ref-off' },
  user: { sub: '7', type: 'admin', roles: ['Whitelabel Admin'] },
  permissions: [],
  modulesOff: ['referrals'],
})
const at = (root: string, fieldName: string) => ({ parentType: { name: root }, fieldName })

describe('referral fields while referrals are switched off', () => {
  it("an agent's own link is refused", async () => {
    const Q = referralsResolvers.Query as any
    await assert.rejects(Q.referralLink(null, { agentId: AGENT }, agent(), at('Query', 'referralLink')), OFF)
    await assert.rejects(Q.agentReferralLink(null, {}, agent(), at('Query', 'agentReferralLink')), OFF)
  })

  it("a whitelabel admin's role name no longer opens agentReferralLink", async () => {
    await assert.rejects((referralsResolvers.Query as any).agentReferralLink(null, { agentId: AGENT }, wlAdmin(), at('Query', 'agentReferralLink')), OFF)
  })

  it('an agent generating its own link is refused despite the exemption', async () => {
    await assert.rejects(
      Promise.resolve().then(() => (referralsResolvers.Mutation as any).generateReferralLink(null, { agentId: AGENT }, agent(), at('Mutation', 'generateReferralLink'))),
      OFF
    )
  })
})
