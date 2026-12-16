/**
 * The player site's referral calls while the whitelabel has referrals switched off (owner, 2026-12-10): a signup or a
 * settled bet creates no new earnings and is answered 200 with a note, but a reversal still runs, so earnings paid
 * before the switch can be taken back. No database: the service and the switches are stubbed.
 */
import { describe, it, before, after, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import Fastify, { type FastifyInstance } from 'fastify'
import { registerInternalReferralRoutes } from '../internalReferral.js'
import { referralIntegrationService } from '@src/services/referrals/referralIntegrationService.js'
import { setModulesOffLoaderForTests, invalidateModulesOff } from '@src/domains/common/moduleAccess.js'

const KEY = 'internal-referral-modules-test-key'
let app: FastifyInstance
let previousKey: string | undefined
const flags: Record<string, Record<string, boolean>> = {
  off: { referralsEnabled: false },
  on: { referralsEnabled: true },
}

before(async () => {
  previousKey = process.env.INTERNAL_API_KEY
  process.env.INTERNAL_API_KEY = KEY
  setModulesOffLoaderForTests(async (tenant) => flags[tenant] ?? null)
  mock.method(referralIntegrationService, 'processSignupForReferee', async () => {})
  mock.method(referralIntegrationService, 'handleBetSettlement', async () => {})
  mock.method(referralIntegrationService, 'handleBetSettlementReversal', async () => {})
  app = Fastify()
  await registerInternalReferralRoutes(app)
  await app.ready()
})

after(async () => {
  await app.close()
  mock.restoreAll()
  setModulesOffLoaderForTests(null)
  invalidateModulesOff()
  if (previousKey === undefined) delete process.env.INTERNAL_API_KEY
  else process.env.INTERNAL_API_KEY = previousKey
})

beforeEach(() => {
  for (const name of ['processSignupForReferee', 'handleBetSettlement', 'handleBetSettlementReversal'] as const) {
    ;(referralIntegrationService[name] as any).mock.resetCalls()
  }
})

const post = (url: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url, headers: { 'x-internal-api-key': KEY }, payload })

const calls = (name: 'processSignupForReferee' | 'handleBetSettlement' | 'handleBetSettlementReversal') =>
  (referralIntegrationService[name] as any).mock.callCount()

describe('internal referral routes with referrals switched off', () => {
  it('skips a signup', async () => {
    const res = await post('/internal/referral/process-signup', { tenant: 'off', refereeId: 5 })
    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.json(), { success: true, skipped: 'referrals off' })
    assert.equal(calls('processSignupForReferee'), 0)
  })

  it('skips a bet settlement', async () => {
    const res = await post('/internal/referral/process-bet-settlement', { tenant: 'off', userId: 5, netRevenue: 10, currency: 'INR', domain: 'sports' })
    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.json(), { success: true, skipped: 'referrals off' })
    assert.equal(calls('handleBetSettlement'), 0)
  })

  it('still reverses a settlement', async () => {
    const res = await post('/internal/referral/process-bet-settlement-reversal', { tenant: 'off', userId: 5, betId: 'b1', domain: 'sports' })
    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.json(), { success: true })
    assert.equal(calls('handleBetSettlementReversal'), 1)
  })
})

describe('internal referral routes with referrals on', () => {
  it('processes a signup and a settlement as before', async () => {
    assert.deepEqual((await post('/internal/referral/process-signup', { tenant: 'on', refereeId: 5 })).json(), { success: true })
    assert.equal(calls('processSignupForReferee'), 1)
    const res = await post('/internal/referral/process-bet-settlement', { tenant: 'on', userId: 5, netRevenue: 10, currency: 'INR', domain: 'casino' })
    assert.deepEqual(res.json(), { success: true })
    assert.equal(calls('handleBetSettlement'), 1)
  })
})
