import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { countChange, fillOf, heatGrid, heatMove, hourSpan, lastBetSplit, peaks, shareText } from './bentoModel'

describe('bentoModel', () => {
  test('lastBetSplit: nested funnel counts become parts of one whole that add back up to the players', () => {
    assert.deepEqual(lastBetSplit({ registered: 1000, bettors30: 200, bettors7: 100, bettorsToday: 25 }), { today: 25, week: 75, month: 100, idle: 800, all: 1000 })
    // out of order (a count read a moment later): nothing goes below zero and the parts still add up
    const odd = lastBetSplit({ registered: 10, bettors30: 4, bettors7: 6, bettorsToday: 2 })
    assert.deepEqual(odd, { today: 2, week: 4, month: 0, idle: 4, all: 10 })
  })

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

  test('peaks: the busiest and quietest hour, the busiest weekday with its share, and the best GGR hour', () => {
    const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, bets: hour === 21 ? 50 : hour === 4 ? 1 : 2, ggr: hour === 22 ? 900 : -10 }))
    const weekdays = Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, bets: i === 6 ? 40 : 10 }))
    assert.deepEqual(peaks(hourly, weekdays), { hour: 21, hourBets: 50, weekday: 7, weekdayShare: 0.4, quietHour: 4, quietBets: 1, ggrHour: 22, ggr: 900 })
  })

  test('peaks: no best GGR hour when no hour kept anything, or GGR is not given', () => {
    const weekdays = [{ weekday: 1, bets: 5 }]
    assert.equal(peaks([{ hour: 0, bets: 5, ggr: -3 }, { hour: 1, bets: 0, ggr: 0 }], weekdays)?.ggrHour, null)
    assert.equal(peaks([{ hour: 0, bets: 5 }], weekdays)?.ggrHour, null)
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
    const { grid, stake, max } = heatGrid([
      { weekday: 7, hour: 17, bets: 10, stake: 2500 },
      { weekday: 1, hour: 0, bets: 3 },
      { weekday: 8, hour: 1, bets: 99 },
      { weekday: 2, hour: 24, bets: 99 },
    ])
    assert.equal(grid.length, 7)
    assert.equal(grid[0].length, 24)
    assert.equal(grid[6][17], 10)
    assert.equal(grid[0][0], 3)
    assert.equal(max, 10)
    assert.equal(stake[6][17], 2500)
    assert.equal(stake[0][0], 0)
  })

  test('countChange: the sign, the count and a percent only when the earlier count was not 0', () => {
    assert.deepEqual(countChange(240, 214), { text: '+26 · +12.1%', up: true })
    assert.deepEqual(countChange(1200, 1250), { text: '−50 · −4.0%', up: false })
    assert.deepEqual(countChange(5, 0), { text: '+5', up: true })
    assert.equal(countChange(7, 7), null)
  })

  test('heatMove: arrows step a day or an hour and stop at the edges; the first press starts at the given cell', () => {
    assert.deepEqual(heatMove(null, 'ArrowRight', [2, 21]), [2, 21])
    assert.deepEqual(heatMove([2, 21], 'ArrowRight', [0, 0]), [2, 22])
    assert.deepEqual(heatMove([2, 21], 'ArrowUp', [0, 0]), [1, 21])
    assert.deepEqual(heatMove([6, 24], 'ArrowRight', [0, 0]), [6, 24])
    assert.deepEqual(heatMove([6, 0], 'ArrowLeft', [0, 0]), [6, 0])
    assert.equal(heatMove([1, 1], 'Enter', [0, 0]), null)
    // the all-days hour bars above row 0 and the weekday totals after hour 23; the empty corner between them holds still
    assert.deepEqual(heatMove([0, 5], 'ArrowUp', [0, 0]), [-1, 5])
    assert.deepEqual(heatMove([-1, 5], 'ArrowUp', [0, 0]), [-1, 5])
    assert.deepEqual(heatMove([3, 23], 'ArrowRight', [0, 0]), [3, 24])
    assert.deepEqual(heatMove([-1, 23], 'ArrowRight', [0, 0]), [-1, 23])
    assert.deepEqual(heatMove([0, 24], 'ArrowUp', [0, 0]), [0, 24])
  })
})
