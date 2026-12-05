import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { countLine, rangeSummary } from './casinoFormat'

describe('casino page copy', () => {
  test('the toolbar\'s second line is the section, then the count once it is known', () => {
    assert.equal(countLine('Gaming', 12520, 'game', 'games'), 'Gaming · 12,520 games')
    assert.equal(countLine('Gaming', 1, 'game', 'games'), 'Gaming · 1 game')
    assert.equal(countLine('Gaming', 0, 'game', 'games'), 'Gaming · 0 games')
    assert.equal(countLine('Gaming', undefined, 'game', 'games'), 'Gaming')
    assert.equal(countLine(null, 8, 'vendor', 'vendors'), '8 vendors')
    assert.equal(countLine(null, undefined, 'vendor', 'vendors'), undefined)
  })

  test('the pagination summary is the range and the total, without "Showing" or the noun', () => {
    assert.equal(rangeSummary({ range: '1–8', total: 8 }), '1–8 of 8')
    assert.equal(rangeSummary({ range: '21–40', total: 12520 }), '21–40 of 12,520')
  })
})
