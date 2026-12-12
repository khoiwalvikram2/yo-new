/**
 * Referral earnings while a whitelabel has referrals switched off (owner, 2026-12-10): no new earnings, from any
 * path. The admin's own paths (deposit approval, sports/casino/matka settlement) call the service directly, not
 * the internal HTTP routes, so the service itself must look at the switch. A reversal still runs: earnings paid
 * before the switch must still be taken back.
 *
 * No database: every `db` method records the call and throws, so "no statement" means the switch stopped the
 * method before it read anything.
 */
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { db, pool } from '@src/db/client.js'
import { referralIntegrationService } from './referralIntegrationService.js'
import { invalidateModulesOff, setModulesOffLoaderForTests } from '@src/domains/common/moduleAccess.js'

const METHODS = ['select', 'insert', 'update', 'delete', 'execute', 'transaction'] as const
const originals: Record<string, unknown> = {}
let touched: string[] = []

before(() => {
  for (const m of METHODS) originals[m] = (db as any)[m]
})
beforeEach(() => {
  touched = []
  for (const m of METHODS) {
    ;(db as any)[m] = () => {
      touched.push(m)
      throw new Error('real database access is not allowed in this test')
    }
  }
  invalidateModulesOff()
  setModulesOffLoaderForTests(async (tenant) =>
    tenant === 'wl-off' ? { referralsEnabled: false } : { referralsEnabled: true }
  )
})
afterEach(() => {
  setModulesOffLoaderForTests(null)
  invalidateModulesOff()
})
after(async () => {
  for (const [m, f] of Object.entries(originals)) (db as any)[m] = f
  await pool.end().catch(() => {})
})

describe('referral earnings while referrals are off', () => {
  test('a deposit creates nothing', async () => {
    await referralIntegrationService.handleDeposit('wl-off', 7, 500, 'INR' as any, true)
    assert.deepEqual(touched, [], 'handleDeposit read the database while referrals are off')
  })

  test('a settled bet creates nothing', async () => {
    await referralIntegrationService.handleBetSettlement('wl-off', 7, -200, 'INR' as any, 'sports', 'b1')
    assert.deepEqual(touched, [], 'handleBetSettlement read the database while referrals are off')
  })

  test('a milestone creates nothing', async () => {
    await referralIntegrationService.handleMilestone('wl-off', 7, 'turnover', { turnover: 10_000 }, 'INR' as any)
    assert.deepEqual(touched, [], 'handleMilestone read the database while referrals are off')
  })

  test('a signup creates nothing', async () => {
    await referralIntegrationService.processSignupForReferee('wl-off', 7, 'INR' as any)
    assert.deepEqual(touched, [], 'processSignupForReferee read the database while referrals are off')
  })

  test('a reversal still runs, so earlier earnings are taken back', async () => {
    await referralIntegrationService.handleBetSettlementReversal('wl-off', 7, 'b1', 'sports')
    assert.ok(touched.length > 0, 'handleBetSettlementReversal skipped the database while referrals are off')
  })

  test('with referrals on, a deposit still looks for the referral', async () => {
    await referralIntegrationService.handleDeposit('wl-on', 7, 500, 'INR' as any, true)
    assert.ok(touched.length > 0, 'handleDeposit skipped the database while referrals are on')
  })
})
