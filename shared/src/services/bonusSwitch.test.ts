/**
 * Bonus campaigns while a whitelabel has bonuses switched off (owner, 2026-12-10): no new award from any trigger.
 * Deposit approval (admin), a manual deposit with "apply bonus", a WeLivePay order (player site), a referral deposit
 * and a signup all find their campaigns through findEligibleCampaigns, so the switch is read there.
 *
 * No database: a drizzle pg-proxy stands in for the transaction, answers app_configs from the test's switch and
 * records every statement.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { drizzle } from 'drizzle-orm/pg-proxy'
import { findEligibleCampaigns, findEligibleCampaignsForDepositTriggers } from './bonusService.js'

function fakeTx(bonusesEnabled: boolean | null) {
  const statements: string[] = []
  const tx = drizzle(async (sqlText: string, _params: unknown[], method: string) => {
    const flat = sqlText.replace(/\s+/g, ' ').toLowerCase()
    statements.push(flat)
    if (flat.includes('"app_configs"')) {
      const rows = bonusesEnabled === null ? [] : [[bonusesEnabled]]
      return { rows: method === 'all' ? rows : rows.map(([v]) => ({ bonuses_enabled: v })) }
    }
    return { rows: [] }
  }) as any
  return { tx, statements }
}

const readsCampaigns = (statements: string[]) => statements.some((s) => s.includes('"bonus_campaigns"'))

describe('findEligibleCampaigns and the bonuses switch', () => {
  test('finds nothing, and reads no campaign, while bonuses are off', async () => {
    const { tx, statements } = fakeTx(false)
    assert.deepEqual(await findEligibleCampaigns('wl', 'deposit', tx), [])
    assert.equal(readsCampaigns(statements), false, 'campaigns were read while bonuses are off')
  })

  test('the deposit triggers find nothing while bonuses are off', async () => {
    const { tx, statements } = fakeTx(false)
    assert.deepEqual(await findEligibleCampaignsForDepositTriggers('wl', tx), [])
    assert.equal(readsCampaigns(statements), false, 'campaigns were read while bonuses are off')
  })

  test('reads the campaigns while bonuses are on', async () => {
    const { tx, statements } = fakeTx(true)
    await findEligibleCampaigns('wl', 'deposit', tx)
    assert.equal(readsCampaigns(statements), true, 'campaigns were not read while bonuses are on')
  })

  test('a whitelabel with no config row counts as on', async () => {
    const { tx, statements } = fakeTx(null)
    await findEligibleCampaigns('wl', 'deposit', tx)
    assert.equal(readsCampaigns(statements), true, 'campaigns were not read with no config row')
  })
})
