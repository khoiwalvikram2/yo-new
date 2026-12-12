/**
 * One deposit gives one pending card per eligible deposit campaign, and every card names its deposit
 * (bonus_awards.deposit_ref, migration 0024) so the player site can list deposits first and the claim of one card
 * can cancel the others (owner, 2026-12-12). awardDepositBonuses is the one loop the three deposit hooks share
 * (deposit approval, a manual deposit with "apply bonus", a WeLivePay order). A deposit that gives no bonus leaves
 * a line in the server log saying why, so a "deposited but got no bonus" complaint can be answered from the logs.
 *
 * No database: a drizzle pg-proxy answers the campaign, player and app_configs reads and records the inserts.
 */
import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import * as bonusService from './bonusService.js'
import { has, insertedValues, sqlFake } from './__tests__/sqlFake.js'

const USER = 4802
const TENANT = 'deposit-awards-test'

type Campaign = Record<string, unknown>
const campaign = (id: number, over: Campaign = {}): Campaign => ({
  id,
  tenant: TENANT,
  name: `Deposit campaign ${id}`,
  domain: 'casino',
  type: 'deposit',
  status: 'active',
  currency: 'INR',
  amount_type: 'percentage',
  percentage: '10',
  distribution_type: 'roll_over',
  wagering: '5',
  ...over,
})

function depositWorld(campaigns: Campaign[], opts: { bonusesEnabled?: boolean; failCampaignRead?: boolean } = {}) {
  let nextAwardId = 9000
  return sqlFake([
    { match: has('from "app_configs"'), rows: [{ bonuses_enabled: opts.bonusesEnabled ?? true }] },
    {
      // The active-campaign list of one bonus type (findEligibleCampaigns).
      match: has('from "bonus_campaigns"', 'order by'),
      rows: (s) => {
        if (opts.failCampaignRead) throw new Error('connection reset')
        return campaigns.filter((c) => s.params.includes(c.type))
      },
    },
    // One campaign by id (awardBonus).
    { match: has('from "bonus_campaigns"'), rows: (s) => campaigns.filter((c) => c.id === s.params[0]) },
    { match: has('from "users"'), rows: [{ bonus_allowed: true }] },
    // The player's earlier cards (the signup one-time check): none.
    { match: has('from "bonus_awards"'), rows: [] },
    { match: has('insert into "bonus_awards"'), rows: () => [{ id: nextAwardId++ }] },
  ])
}

const awardInserts = (statements: { flat: string; params: unknown[] }[]) =>
  statements.filter((s) => s.flat.startsWith('insert into "bonus_awards"')).map(insertedValues)

afterEach(() => mock.restoreAll())

describe('awardDepositBonuses', () => {
  test('every card of one deposit carries that deposit\'s ref', async () => {
    const { tx, statements } = depositWorld([campaign(31), campaign(32, { amount_type: 'fixed', amount: '50' })])
    const result = await bonusService.awardDepositBonuses({ tenant: TENANT, userId: USER, depositAmount: 500, depositRef: 'dr:77', tx })
    const inserts = awardInserts(statements)
    assert.equal(inserts.length, 2)
    assert.deepEqual(inserts.map((v) => [v.campaign_id, v.deposit_ref, v.trigger_amount]), [[31, 'dr:77', '500'], [32, 'dr:77', '500']])
    assert.deepEqual(result.awarded, [9000, 9001])
    assert.deepEqual(result.refused, [])
  })

  test('a campaign that refuses the deposit is logged with its reason; the others still award', async () => {
    const warn = mock.method(console, 'warn', () => {})
    const { tx, statements } = depositWorld([
      campaign(41, { deposit_condition_type: 'greater_than', deposit_condition_amount: '1000' }),
      campaign(42),
    ])
    const result = await bonusService.awardDepositBonuses({ tenant: TENANT, userId: USER, depositAmount: 500, depositRef: 'wlp:12', tx })
    assert.deepEqual(awardInserts(statements).map((v) => [v.campaign_id, v.deposit_ref]), [[42, 'wlp:12']])
    assert.deepEqual(result.refused, [{ campaignId: 41, reason: 'Deposit condition not met' }])
    const lines = warn.mock.calls.filter((c) => c.arguments[0] === '[bonus] deposit bonus not awarded')
    assert.equal(lines.length, 1)
    assert.deepEqual(lines[0].arguments[1], {
      tenant: TENANT,
      userId: USER,
      depositRef: 'wlp:12',
      depositAmount: 500,
      campaignId: 41,
      campaignType: 'deposit',
      reason: 'Deposit condition not met',
    })
  })

  test('a deposit with no active deposit campaign says so in the log', async () => {
    const info = mock.method(console, 'info', () => {})
    const { tx, statements } = depositWorld([])
    const result = await bonusService.awardDepositBonuses({ tenant: TENANT, userId: USER, depositAmount: 500, depositRef: 'adj:5', tx })
    assert.equal(awardInserts(statements).length, 0)
    assert.deepEqual(result, { awarded: [], refused: [] })
    const lines = info.mock.calls.filter((c) => c.arguments[0] === '[bonus] no active deposit campaign')
    assert.equal(lines.length, 1)
    assert.deepEqual(lines[0].arguments[1], { tenant: TENANT, userId: USER, depositRef: 'adj:5', depositAmount: 500, bonusesEnabled: true })
  })

  test('the log says when the whitelabel has bonuses switched off', async () => {
    const info = mock.method(console, 'info', () => {})
    const { tx, statements } = depositWorld([campaign(51)], { bonusesEnabled: false })
    await bonusService.awardDepositBonuses({ tenant: TENANT, userId: USER, depositAmount: 500, depositRef: 'dr:78', tx })
    assert.equal(awardInserts(statements).length, 0)
    const lines = info.mock.calls.filter((c) => c.arguments[0] === '[bonus] no active deposit campaign')
    assert.equal(lines.length, 1)
    assert.equal((lines[0].arguments[1] as any).bonusesEnabled, false)
  })

  test('a failure is logged, never thrown: the deposit it follows has already been credited', async () => {
    const error = mock.method(console, 'error', () => {})
    const { tx } = depositWorld([campaign(61)], { failCampaignRead: true })
    const result = await bonusService.awardDepositBonuses({ tenant: TENANT, userId: USER, depositAmount: 500, depositRef: 'dr:79', tx })
    assert.deepEqual(result, { awarded: [], refused: [] })
    const lines = error.mock.calls.filter((c) => c.arguments[0] === '[bonus] deposit bonuses failed')
    assert.equal(lines.length, 1)
    const fields = lines[0].arguments[1] as any
    assert.equal(fields.depositRef, 'dr:79')
    assert.match(String(fields.error), /connection reset/)
  })
})

describe('awardBonus and deposit_ref', () => {
  test('a card no deposit created has no deposit ref', async () => {
    const { tx, statements } = depositWorld([campaign(71, { type: 'signup', amount_type: 'fixed', amount: '25' })])
    const result = await bonusService.awardBonus({ tenant: TENANT, userId: USER, campaignId: 71, tx })
    assert.equal(result.success, true)
    const [values] = awardInserts(statements)
    assert.equal(values.deposit_ref ?? null, null)
  })
})

describe('deposit ref formats', () => {
  test('dr: a deposit request, wlp: a gateway order without one, adj: an admin manual deposit', () => {
    assert.equal(bonusService.depositRefFor.depositRequest(77), 'dr:77')
    assert.equal(bonusService.depositRefFor.welivepayOrder(12), 'wlp:12')
    assert.equal(bonusService.depositRefFor.manualDeposit(5), 'adj:5')
  })
})
