import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { bonusCardsLine, sentenceCase, splitCardStats } from './bonusAwardsLabels'
import type { BonusStatDef } from './bonusAwardsModel'

describe('bonus awards labels', () => {
  test('raw server words read in sentence case; blanks stay blank', () => {
    assert.equal(sentenceCase('sports'), 'Sports')
    assert.equal(sentenceCase('DEPOSIT_MATCH'), 'Deposit match')
    assert.equal(sentenceCase('free-spins'), 'Free spins')
    assert.equal(sentenceCase(''), '')
    assert.equal(sentenceCase(null), '')
  })

  test('the toolbar line carries the group, the count and the time zone', () => {
    assert.equal(bonusCardsLine('Trading', 3), 'Trading · 3 bonus cards · Times in IST')
    assert.equal(bonusCardsLine('Trading', 1), 'Trading · 1 bonus card · Times in IST')
    assert.equal(bonusCardsLine(undefined, 1240), '1,240 bonus cards · Times in IST')
    assert.equal(bonusCardsLine('Trading', undefined), 'Trading · Times in IST')
  })

  test('four card figures go to the strip with short notes; the rest go to Insights in order', () => {
    const stat = (key: string, note?: string): BonusStatDef => ({ key, label: key, value: '1', note, hue: 'ind' })
    const { strip, insights } = splitCardStats([
      stat('totalBonusPaid', 'Award amounts — active + completed cards (filtered)'),
      stat('bonusWallet', 'long'),
      stat('wageringRemaining', 'long'),
      stat('bonusToCash', 'Cash credits'),
      stat('bonusUses'),
      stat('total'),
      stat('pending'),
      stat('cancelled'),
    ])
    assert.deepStrictEqual(strip.map((s) => s.key), ['total', 'totalBonusPaid', 'bonusWallet', 'wageringRemaining'])
    assert.deepStrictEqual(strip.map((s) => s.note), [undefined, 'Active and completed cards', 'Bonus wallet balances', 'Active cards only'])
    assert.deepStrictEqual(insights.map((s) => s.key), ['bonusToCash', 'bonusUses', 'pending', 'cancelled'])
    assert.equal(insights[0].note, 'Cash credits', 'figures in Insights keep their own note')
  })
})
