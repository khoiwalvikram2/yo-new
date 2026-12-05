import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { betStatusLabel, runningLine } from './runningModel'

describe('runningModel', () => {
  test('the toolbar line names the group and the pending sessions once the list has answered', () => {
    assert.equal(runningLine('Gaming', 2), 'Gaming · 2 sessions pending')
    assert.equal(runningLine('Gaming', 1), 'Gaming · 1 session pending')
    assert.equal(runningLine('Gaming', undefined), 'Gaming')
    assert.equal(runningLine(null, 0), '0 sessions pending')
    assert.equal(runningLine(null, undefined), undefined)
  })

  test('a bet status reads in sentence case; what the server sent is not changed', () => {
    assert.equal(betStatusLabel('active'), 'Active')
    assert.equal(betStatusLabel('PENDING_SETTLEMENT'), 'Pending settlement')
    assert.equal(betStatusLabel(' '), '—')
  })
})
