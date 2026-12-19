/**
 * The admin's Live Casino tab holds the old Casino tab (owner 2026-12-19): live_casino reads live_casino and casino,
 * the other main categories only themselves, and a casino category or game belongs to the Live Casino tab.
 *   node --test --import tsx src/repos/casino/liveCasinoTab.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { adminTabOf, mainCategoryMembers } from './liveCasinoTab.js'

describe('the Live Casino tab', () => {
  it('reads live_casino and casino; casino and slots read only themselves', () => {
    assert.deepEqual(mainCategoryMembers('live_casino'), ['live_casino', 'casino'])
    assert.deepEqual(mainCategoryMembers('casino'), ['casino'])
    assert.deepEqual(mainCategoryMembers('slots'), ['slots'])
  })

  it('a casino category or game sits on the Live Casino tab', () => {
    assert.equal(adminTabOf('casino'), 'live_casino')
    assert.equal(adminTabOf('live_casino'), 'live_casino')
    assert.equal(adminTabOf('slots'), 'slots')
  })
})
