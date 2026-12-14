/**
 * Weekly Losing referral rewards (owner 2026-12-14): the direct referrer earns a % of the referee's weekly loss.
 * Casino Losing reads casino only, Sports Losing sports only, Total Losing both netted together.
 *
 * Run: npx tsx --test src/services/referrals/__tests__/weeklyLosing.test.ts
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LOSING_RULE_TYPES,
  isLosingRuleType,
  losingModesConflict,
  losingDomains,
  losingRulesInForce,
  weeklyLossBase,
  rulePercent,
  losingReward,
  completedIstWeeks,
  ruleCoversWeek,
  weekDecision,
} from '../weeklyLosing.js'

describe('the three losing rule types', () => {
  test('are Casino, Sports and Total Losing', () => {
    assert.deepEqual([...LOSING_RULE_TYPES], ['CASINO_LOSING', 'SPORTS_LOSING', 'TOTAL_LOSING'])
    assert.equal(isLosingRuleType('TOTAL_LOSING'), true)
    assert.equal(isLosingRuleType('LOSS_SHARE'), false)
  })

  test('each reads its own products; Total reads casino and sports', () => {
    assert.deepEqual(losingDomains('CASINO_LOSING'), ['casino'])
    assert.deepEqual(losingDomains('SPORTS_LOSING'), ['sports'])
    assert.deepEqual(losingDomains('TOTAL_LOSING'), ['casino', 'sports'])
  })
})

describe('Total Losing never runs with the separate ones (the same loss would be paid twice)', () => {
  test('Total with Casino or Sports is a conflict', () => {
    assert.equal(losingModesConflict(['TOTAL_LOSING', 'CASINO_LOSING']), true)
    assert.equal(losingModesConflict(['SPORTS_LOSING', 'SIGNUP_CPA', 'TOTAL_LOSING']), true)
  })

  test('Total alone, or Casino and Sports together, is fine', () => {
    assert.equal(losingModesConflict(['TOTAL_LOSING', 'SIGNUP_CPA']), false)
    assert.equal(losingModesConflict(['CASINO_LOSING', 'SPORTS_LOSING']), false)
    assert.equal(losingModesConflict([]), false)
  })
})

describe('losingRulesInForce', () => {
  const rule = (ruleType: string, isActive = true) => ({ ruleType, isActive, createdAt: new Date('2026-12-01T00:00:00Z') })

  test('keeps only active losing rules whose mode is on', () => {
    const rules = [rule('CASINO_LOSING'), rule('SPORTS_LOSING', false), rule('SIGNUP_CPA'), rule('TOTAL_LOSING')]
    assert.deepEqual(
      losingRulesInForce(rules, ['CASINO_LOSING', 'SPORTS_LOSING', 'SIGNUP_CPA']).map((r) => r.ruleType),
      ['CASINO_LOSING'],
    )
  })

  test('if Total and a separate one are somehow both on, only Total pays', () => {
    const rules = [rule('CASINO_LOSING'), rule('TOTAL_LOSING')]
    assert.deepEqual(
      losingRulesInForce(rules, ['CASINO_LOSING', 'TOTAL_LOSING']).map((r) => r.ruleType),
      ['TOTAL_LOSING'],
    )
  })
})

describe('weeklyLossBase: the loss a rule pays on (player P/L, negative = the player lost)', () => {
  // The owner's example: casino lost 1,000, sports won 400.
  const week = { casino: -1000, sports: 400 }

  test('Casino Losing pays on the casino loss alone', () => {
    assert.equal(weeklyLossBase('CASINO_LOSING', week), 1000)
  })

  test('Sports Losing pays nothing when the player won at sports', () => {
    assert.equal(weeklyLossBase('SPORTS_LOSING', week), 0)
  })

  test('Total Losing nets both: 1,000 lost less 400 won is 600', () => {
    assert.equal(weeklyLossBase('TOTAL_LOSING', week), 600)
  })

  test('Total Losing pays nothing when the net is a win', () => {
    assert.equal(weeklyLossBase('TOTAL_LOSING', { casino: -300, sports: 500 }), 0)
  })

  test('a sports loss counts for Sports and Total', () => {
    assert.equal(weeklyLossBase('SPORTS_LOSING', { casino: 0, sports: -250.5 }), 250.5)
    assert.equal(weeklyLossBase('TOTAL_LOSING', { casino: -100, sports: -250.5 }), 350.5)
  })
})

describe('rulePercent and losingReward', () => {
  test('the percentage is fixedAmounts[1] as the admin form saves it, else tierRates[1]', () => {
    assert.equal(rulePercent({ fixedAmounts: { 1: 10 } }), 10)
    assert.equal(rulePercent({ fixedAmounts: { '1': '7.5' } }), 7.5)
    assert.equal(rulePercent({ fixedAmounts: {}, tierRates: { 1: 4 } }), 4)
    assert.equal(rulePercent({}), 0)
  })

  test('a percentage outside 0-100 is held to it', () => {
    assert.equal(rulePercent({ fixedAmounts: { 1: 150 } }), 100)
    assert.equal(rulePercent({ fixedAmounts: { 1: -5 } }), 0)
  })

  test('the reward is the percentage of the loss, in paise', () => {
    assert.equal(losingReward(1000, 10), 100)
    assert.equal(losingReward(600, 10), 60)
    assert.equal(losingReward(333.33, 7.5), 25)
    assert.equal(losingReward(0, 10), 0)
  })
})

describe('completedIstWeeks: Monday 00:00 to Monday 00:00 IST, newest first', () => {
  test('on a Wednesday the last two completed weeks are the ones before this Monday', () => {
    // Wednesday 2026-12-16 10:00 IST
    const weeks = completedIstWeeks(new Date('2026-12-16T04:30:00Z'), 2)
    assert.deepEqual(
      weeks.map((w) => [w.from.toISOString(), w.to.toISOString()]),
      [
        ['2026-12-06T18:30:00.000Z', '2026-12-13T18:30:00.000Z'],
        ['2026-11-29T18:30:00.000Z', '2026-12-06T18:30:00.000Z'],
      ],
    )
  })

  test('at Monday 00:00 IST the week that just ended is the newest', () => {
    const weeks = completedIstWeeks(new Date('2026-12-13T18:30:00Z'), 1) // Monday 2026-12-14 00:00 IST
    assert.equal(weeks[0]!.to.toISOString(), '2026-12-13T18:30:00.000Z')
  })
})

describe('ruleCoversWeek: a rule pays a week only if it existed before the week ended', () => {
  const week = { from: new Date('2026-12-07T18:30:00Z'), to: new Date('2026-12-14T18:30:00Z') }

  test('a rule made during the week covers it', () => {
    assert.equal(ruleCoversWeek(new Date('2026-12-10T00:00:00Z'), week), true)
  })

  test('a rule made after the week does not pay it back', () => {
    assert.equal(ruleCoversWeek(new Date('2026-12-15T00:00:00Z'), week), false)
    assert.equal(ruleCoversWeek('2026-12-14T18:30:00.000Z', week), false)
  })
})

describe('weekDecision', () => {
  test('no loss pays nothing', () => {
    assert.equal(weekDecision({ lossBase: 0, openInRuleDomains: true, lastChance: false }), 'none')
  })

  test('a loss with bets of that week still open waits for them', () => {
    assert.equal(weekDecision({ lossBase: 500, openInRuleDomains: true, lastChance: false }), 'defer')
  })

  test('the oldest week looked at pays on what has settled, open bets or not', () => {
    assert.equal(weekDecision({ lossBase: 500, openInRuleDomains: true, lastChance: true }), 'pay')
  })

  test('a loss with nothing open pays', () => {
    assert.equal(weekDecision({ lossBase: 500, openInRuleDomains: false, lastChance: false }), 'pay')
  })
})
