/**
 * A campaign's Usage Per Player cap (owner 2026-12-14: it starts Unlimited). Null or absent is no cap, as in the
 * deposit and claim paths (shared bonusService, user-backend); the weekly losing bonus job used to read it as 1.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/services/__tests__/bonusUsageLimit.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { usageLimitReached } from '../bonusUsageLimit.js'

describe('usageLimitReached', () => {
  it('no cap (null or absent) is never reached', () => {
    assert.equal(usageLimitReached(0, null), false)
    assert.equal(usageLimitReached(25, null), false)
    assert.equal(usageLimitReached(3, undefined), false)
  })
  it('a cap is reached once that many awards exist', () => {
    assert.equal(usageLimitReached(0, 1), false)
    assert.equal(usageLimitReached(1, 1), true)
    assert.equal(usageLimitReached(2, 3), false)
    assert.equal(usageLimitReached(3, 3), true)
  })
})
