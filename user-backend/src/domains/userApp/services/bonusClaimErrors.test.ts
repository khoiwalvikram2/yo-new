/**
 * The words a player sees when claiming a bonus (claimBonusCampaign, redeemBonusCode) fails (owner, 2026-12-12):
 * a known refusal keeps a clear message; anything else shows a generic one and the real error is logged.
 *
 * Run: node --test --import tsx src/domains/userApp/services/bonusClaimErrors.test.ts
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  BONUS_CLAIM_GENERIC_MESSAGE,
  BonusClaimRefusal,
  bonusAwardFailure,
  bonusClaimErrorMessage,
} from './bonusClaimErrors.js'

function logged(run: () => string): { out: string; lines: unknown[][] } {
  const lines: unknown[][] = []
  const original = console.error
  console.error = (...args: unknown[]) => {
    lines.push(args)
  }
  try {
    return { out: run(), lines }
  } finally {
    console.error = original
  }
}

describe('bonus claim errors', () => {
  test('the generic message', () => {
    assert.equal(BONUS_CLAIM_GENERIC_MESSAGE, 'Could not claim this bonus. Please try again.')
  })

  test('a refusal is shown as it is, and nothing is logged', () => {
    const { out, lines } = logged(() => bonusClaimErrorMessage(new BonusClaimRefusal('Invalid bonus code'), 'redeemBonusCode'))
    assert.equal(out, 'Invalid bonus code')
    assert.equal(lines.length, 0)
  })

  test('any other error shows the generic message; the real one is logged with where it happened', () => {
    const raw = Object.assign(new Error('Failed query: insert into "bonus_awards" ("id") values (default)\nparams: 1'), {
      cause: new Error('numeric field overflow'),
    })
    const { out, lines } = logged(() => bonusClaimErrorMessage(raw, 'claimBonusCampaign'))
    assert.equal(out, BONUS_CLAIM_GENERIC_MESSAGE)
    const text = lines.flat().map((a) => (a instanceof Error ? a.message : String(a))).join(' ')
    assert.match(text, /claimBonusCampaign/)
    assert.match(text, /numeric field overflow/, 'the driver\'s own message is logged')
    assert.match(text, /insert into "bonus_awards"/, 'and the statement that failed')
  })

  test('not even an Error: still the generic message', () => {
    const { out } = logged(() => bonusClaimErrorMessage('boom', 'claimBonusCampaign'))
    assert.equal(out, BONUS_CLAIM_GENERIC_MESSAGE)
  })

  test('awardBonus refusals become refusals in the player\'s words', () => {
    const cases: [string, string][] = [
      ['Already awarded', 'You have already claimed this bonus'],
      ['Usage limit reached', 'You have reached the usage limit for this bonus'],
      ['Campaign player limit reached', 'This bonus has reached its player limit'],
      ['Campaign not found', 'Campaign not found or not claimable'],
      ['Campaign is not active', 'This bonus is not active'],
      ['Bonuses are disabled for this user', 'Bonuses are not available for your account'],
      ['Excluded from this campaign', 'This bonus is not available for your account'],
      ['Excluded from this campaign (agent)', 'This bonus is not available for your account'],
      ['Daily first deposit bonus already granted today', 'You have already received this bonus today'],
    ]
    for (const [award, player] of cases) {
      const err = bonusAwardFailure(award)
      assert.ok(err instanceof BonusClaimRefusal, award)
      assert.equal(err.message, player)
    }
  })

  test('an awardBonus message that is not a known refusal (a database error) is not shown to the player', () => {
    const err = bonusAwardFailure('Failed query: insert into "bonus_awards" ... params: 1,2')
    assert.ok(!(err instanceof BonusClaimRefusal))
    const { out } = logged(() => bonusClaimErrorMessage(err, 'claimBonusCampaign'))
    assert.equal(out, BONUS_CLAIM_GENERIC_MESSAGE)
    assert.ok(!(bonusAwardFailure(undefined) instanceof BonusClaimRefusal))
  })
})
