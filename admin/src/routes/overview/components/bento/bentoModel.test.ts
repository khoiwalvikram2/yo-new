import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { countChange, fillOf, heatGrid, hourSpan, peaks, shareText, sparkPoints } from './bentoModel'

describe('bentoModel', () => {
  test('a share is a whole percent, and "—" when its base is 0 (never 0% of nothing)', () => {
    assert.equal(shareText(214, 1318), '16%')
    assert.equal(shareText(0, 40), '0%')
    assert.equal(shareText(5, 0), '—')
    assert.equal(shareText(0, 0), '—')
  })

  test('a bar fill stays within 0..100 and is 0 on a 0 base', () => {
    assert.equal(fillOf(1, 4), 25)
    assert.equal(fillOf(9, 4), 100)
    assert.equal(fillOf(-2, 4), 0)
    assert.equal(fillOf(3, 0), 0)
  })

  test('peaks: the busiest hour and weekday by bets, and that weekday\'s share of every bet', () => {
    const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, bets: hour === 21 ? 50 : 2 }))
    const weekdays = Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, bets: i === 6 ? 40 : 10 }))
    assert.deepEqual(peaks(hourly, weekdays), { hour: 21, weekday: 7, weekdayShare: 0.4 })
  })

  test('peaks: a window without bets has none', () => {
    assert.equal(peaks([{ hour: 0, bets: 0 }], [{ weekday: 1, bets: 0 }]), null)
    assert.equal(peaks([], []), null)
  })

  test('an hour span wraps past midnight', () => {
    assert.equal(hourSpan(21), '21:00–22:00')
    assert.equal(hourSpan(23), '23:00–00:00')
  })

  test('heatGrid: weekday rows × 24 hours, odd cells dropped, the busiest cell as the scale', () => {
    const { grid, max } = heatGrid([
      { weekday: 7, hour: 17, bets: 10 },
      { weekday: 1, hour: 0, bets: 3 },
      { weekday: 8, hour: 1, bets: 99 },
      { weekday: 2, hour: 24, bets: 99 },
    ])
    assert.equal(grid.length, 7)
    assert.equal(grid[0].length, 24)
    assert.equal(grid[6][17], 10)
    assert.equal(grid[0][0], 3)
    assert.equal(max, 10)
  })

  test('countChange: the sign, the count and a percent only when the earlier count was not 0', () => {
    assert.deepEqual(countChange(240, 214), { text: '+26 · +12.1%', up: true })
    assert.deepEqual(countChange(1200, 1250), { text: '−50 · −4.0%', up: false })
    assert.deepEqual(countChange(5, 0), { text: '+5', up: true })
    assert.equal(countChange(7, 7), null)
  })

  test('sparkPoints: x over the slots of the longer series, y on one shared scale', () => {
    // 3 slots wide; the current window has 2 so far.
    assert.equal(sparkPoints([0, 10], 3, 10, 44), '0.00,42.00 50.00,2.00')
    assert.equal(sparkPoints([5], 1, 10, 44), '0.00,22.00')
  })
})
