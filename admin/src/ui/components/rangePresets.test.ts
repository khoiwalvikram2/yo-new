/**
 * The four ranges every date filter offers. What must not drift: last week is the previous Monday to
 * Sunday (the week the commission cycles and the weekly losing bonus count), and last month is the calendar
 * month before this one, across a year end and a February.
 */
import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import {
  STANDARD_RANGES,
  dayCount,
  formatDay,
  formatDayRange,
  isStandardRange,
  matchStandardRange,
  standardRangeDays,
} from './rangePresets'

describe('rangePresets', () => {
  test('the four ranges, in the order the chips show them', () => {
    assert.deepEqual(STANDARD_RANGES.map((range) => range.label), ['Today', 'Yesterday', 'Last week', 'Last month'])
    assert.equal(isStandardRange('lastWeek'), true)
    assert.equal(isStandardRange('last7days'), false)
  })

  test('today and yesterday are single days', () => {
    assert.deepEqual(standardRangeDays('today', '2026-09-22'), { from: '2026-09-22', to: '2026-09-22' })
    assert.deepEqual(standardRangeDays('yesterday', '2026-09-22'), { from: '2026-09-21', to: '2026-09-21' })
    assert.deepEqual(standardRangeDays('yesterday', '2026-03-01'), { from: '2026-02-28', to: '2026-02-28' })
  })

  test('last week is the Monday to Sunday before the week today is in', () => {
    const week = { from: '2026-09-14', to: '2026-09-20' }
    // Mon 21, Tue 22 and Sun 27 Sep are all in the week of 21-27 Sep
    for (const today of ['2026-09-21', '2026-09-22', '2026-09-27']) {
      assert.deepEqual(standardRangeDays('lastWeek', today), week, today)
    }
    // Sun 20 Sep still belongs to 14-20 Sep
    assert.deepEqual(standardRangeDays('lastWeek', '2026-09-20'), { from: '2026-09-07', to: '2026-09-13' })
    assert.equal(dayCount(week.from, week.to), 7)
  })

  test('last week reaches back over a year end', () => {
    // Fri 1 Jan 2027 is in the week of Mon 28 Dec 2026
    assert.deepEqual(standardRangeDays('lastWeek', '2027-01-01'), { from: '2026-12-21', to: '2026-12-27' })
  })

  test('last month is the whole calendar month before this one', () => {
    assert.deepEqual(standardRangeDays('lastMonth', '2026-09-22'), { from: '2026-08-01', to: '2026-08-31' })
    assert.deepEqual(standardRangeDays('lastMonth', '2026-03-31'), { from: '2026-02-01', to: '2026-02-28' })
    assert.deepEqual(standardRangeDays('lastMonth', '2028-03-01'), { from: '2028-02-01', to: '2028-02-29' })
    assert.deepEqual(standardRangeDays('lastMonth', '2027-01-15'), { from: '2026-12-01', to: '2026-12-31' })
  })

  test('a range is matched to its name only when both ends agree', () => {
    assert.equal(matchStandardRange('2026-09-14', '2026-09-20', '2026-09-22'), 'lastWeek')
    assert.equal(matchStandardRange('2026-09-22', '2026-09-22', '2026-09-22'), 'today')
    assert.equal(matchStandardRange('2026-09-14', '2026-09-21', '2026-09-22'), undefined)
    assert.equal(matchStandardRange('2026-09-16', '2026-09-22', '2026-09-22'), undefined, 'the last 7 days are not a named range')
  })

  test('days are counted with both ends and printed the way the app prints dates', () => {
    assert.equal(dayCount('2026-09-22', '2026-09-22'), 1)
    assert.equal(dayCount('2026-08-01', '2026-08-31'), 31)
    assert.equal(formatDay('2026-11-09'), '09 Nov 2026')
    assert.equal(formatDayRange('2026-11-09', '2026-11-15'), '09 Nov 2026 – 15 Nov 2026')
    assert.equal(formatDay('not a day'), 'not a day')
  })
})
