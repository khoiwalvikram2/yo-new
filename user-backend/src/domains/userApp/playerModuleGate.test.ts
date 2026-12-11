import test from 'node:test'
import assert from 'node:assert/strict'
import {
  moduleOffMeta,
  PLAYER_MODULE_OFF_MESSAGE,
  playerModuleSwitchesFrom,
  signupReferralUnderSwitches,
} from './playerModuleGate.js'

const allOn = { referrals: true, bonuses: true, agents: true }

test('a missing or null switch is on; only an explicit false turns it off', () => {
  assert.deepEqual(playerModuleSwitchesFrom(undefined), allOn)
  assert.deepEqual(playerModuleSwitchesFrom({ referralsEnabled: null, bonusesEnabled: true }), allOn)
  assert.deepEqual(
    playerModuleSwitchesFrom({ referralsEnabled: false, bonusesEnabled: false, agentsEnabled: false }),
    { referrals: false, bonuses: false, agents: false },
  )
})

test('moduleOffMeta refuses with 403 only when the module is off', () => {
  assert.equal(moduleOffMeta('bonuses', allOn), null)
  assert.deepEqual(moduleOffMeta('bonuses', { ...allOn, bonuses: false }), {
    code: 403,
    message: PLAYER_MODULE_OFF_MESSAGE.bonuses,
  })
  assert.deepEqual(moduleOffMeta('referrals', { ...allOn, referrals: false })?.code, 403)
})

test('an agent link signs up a plain player when agents are off', () => {
  const agent = { kind: 'agent', agentId: '7', playerType: 'SHARING_AGENT_PLAYER' } as const
  assert.deepEqual(signupReferralUnderSwitches(agent, allOn), agent)
  assert.deepEqual(signupReferralUnderSwitches(agent, { ...allOn, agents: false }), { kind: 'none' })
  assert.deepEqual(signupReferralUnderSwitches(agent, { ...allOn, referrals: false }), agent)
})

test('a player referral code is dropped when referrals are off', () => {
  const user = { kind: 'user', userReferrerId: 12 } as const
  assert.deepEqual(signupReferralUnderSwitches(user, allOn), user)
  assert.deepEqual(signupReferralUnderSwitches(user, { ...allOn, referrals: false }), { kind: 'none' })
  assert.deepEqual(signupReferralUnderSwitches(user, { ...allOn, agents: false }), user)
  assert.deepEqual(signupReferralUnderSwitches({ kind: 'none' }, { referrals: false, bonuses: false, agents: false }), {
    kind: 'none',
  })
})
