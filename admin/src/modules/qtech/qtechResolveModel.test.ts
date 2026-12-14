import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { canResolveQtech, qtechResolutionSummary, qtechSettlePreview } from './qtechResolveModel'

const fmt = (n: number, c = 'INR') => `${c} ${n.toFixed(2)}`

describe('who may settle or void a QTech round by hand', () => {
  test('only the platform Super Admin (all:*)', () => {
    assert.equal(canResolveQtech({ isAgent: false, permissions: [{ domain: 'all', actions: ['*'] }] }), true)
    assert.equal(canResolveQtech({ isAgent: false, permissions: [{ domain: 'casino', actions: ['read', 'write'] }, { domain: 'casino.bets', actions: ['view'] }] }), false)
    assert.equal(canResolveQtech({ isAgent: true, permissions: [{ domain: 'all', actions: ['*'] }] }), false)
    assert.equal(canResolveQtech({ isAgent: false, permissions: undefined }), false)
  })
})

describe('what a settle will book', () => {
  test('a win: status, the player result and the cash credited now', () => {
    assert.deepEqual(qtechSettlePreview({ totalStake: 100, interimPaid: 0 }, 250), { ok: true, status: 'won', net: 150, credit: 250 })
  })
  test('payout 0 is a loss that credits nothing', () => {
    assert.deepEqual(qtechSettlePreview({ totalStake: 100, interimPaid: 0 }, 0), { ok: true, status: 'lost', net: -100, credit: 0 })
  })
  test('what QT already paid is not credited again', () => {
    assert.deepEqual(qtechSettlePreview({ totalStake: 100, interimPaid: 40 }, 100), { ok: true, status: 'won', net: 0, credit: 60 })
  })
  test('no payout yet, a negative one, or one below what QT already paid is not bookable', () => {
    assert.equal(qtechSettlePreview({ totalStake: 100, interimPaid: 0 }, null).ok, false)
    assert.equal(qtechSettlePreview({ totalStake: 100, interimPaid: 0 }, -5).ok, false)
    const below = qtechSettlePreview({ totalStake: 100, interimPaid: 40 }, 30)
    assert.equal(below.ok, false)
    assert.match(below.ok ? '' : below.message ?? '', /already paid/)
  })
})

describe('how a round settled by hand reads', () => {
  test('settle names the payout; void names the refund', () => {
    assert.equal(
      qtechResolutionSummary({ action: 'SETTLE', payout: 250, credit: 250, reason: 'r', actorId: 'a', at: 'x' }, 'INR', fmt),
      'Settled by hand with a total payout of INR 250.00',
    )
    assert.equal(
      qtechResolutionSummary({ action: 'VOID', payout: null, credit: 50.5, reason: 'r', actorId: 'a', at: 'x' }, 'INR', fmt),
      'Voided by hand: INR 50.50 refunded',
    )
  })
})
