import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { reportProducts, withoutOffModuleOptions } from './reportProducts'

describe('reportProducts (owner 2026-12-10: an off product shows in no report)', () => {
  test('an admin sees every product that is on', () => {
    assert.deepEqual(reportProducts(false, null, []), ['sports', 'casino', 'matka'])
    assert.deepEqual(reportProducts(false, ['sports'], ['casino']), ['sports', 'matka'])
  })

  test('an agent sees its allowed products that are on; no list means all three', () => {
    assert.deepEqual(reportProducts(true, null, []), ['sports', 'casino', 'matka'])
    assert.deepEqual(reportProducts(true, ['matka', 'SPORTS'], []), ['sports', 'matka'])
    assert.deepEqual(reportProducts(true, ['matka', 'sports'], ['matka']), ['sports'])
    assert.deepEqual(reportProducts(true, [], []), [])
  })

  test('drops the options named after a module that is off', () => {
    const options = [
      { label: 'All Domains', value: 'all' },
      { label: 'Players', value: 'players' },
      { label: 'Agents', value: 'agents' },
      { label: 'Sports', value: 'sports' },
      { label: 'Casino', value: 'casino' },
    ]
    assert.deepEqual(withoutOffModuleOptions(options, ['casino', 'agents']).map((o) => o.value), ['all', 'players', 'sports'])
    assert.equal(withoutOffModuleOptions(options, []), options)
  })
})
