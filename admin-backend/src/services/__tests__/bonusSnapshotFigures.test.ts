/**
 * The daily 'bonuses' snapshot's liability (owner, 2026-12-12). bonusIssued already counts only pending + active
 * cards, yet the liability subtracted the redeemed (completed) and expired amounts from it again: a day with cards
 * completed or expired reported less owed than the cards still open, down to 0. The liability is the pending + active
 * amounts; issued and redeemed keep their meaning.
 *
 * Run: node --test --import tsx src/services/__tests__/bonusSnapshotFigures.test.ts
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { bonusSnapshotFigures } from '../bonusSnapshotFigures.js'

describe('bonuses snapshot figures', () => {
  test('the liability is what pending and active cards still owe, not issued minus redeemed minus expired', () => {
    // 300 still open (pending + active), 100 completed, 50 expired.
    const f = bonusSnapshotFigures({ totalIssued: '300', totalRedeemed: '100', totalExpired: '50', totalOutstanding: '300' })
    assert.equal(f.bonusLiability, 300)
    assert.equal(f.bonusIssued, 300, 'issued keeps its meaning: pending + active')
    assert.equal(f.bonusRedeemed, 100, 'redeemed keeps its meaning: completed')
  })

  test('completed and expired cards alone owe nothing; open cards are never hidden by them', () => {
    assert.equal(bonusSnapshotFigures({ totalIssued: 0, totalRedeemed: 500, totalExpired: 200, totalOutstanding: 0 }).bonusLiability, 0)
    assert.equal(bonusSnapshotFigures({ totalIssued: 120, totalRedeemed: 500, totalExpired: 0, totalOutstanding: 120 }).bonusLiability, 120)
  })

  test('missing or unreadable sums count as 0', () => {
    assert.deepEqual(bonusSnapshotFigures({ totalIssued: null, totalRedeemed: undefined, totalExpired: 'x', totalOutstanding: null }), {
      bonusIssued: 0,
      bonusRedeemed: 0,
      bonusLiability: 0,
    })
  })
})
