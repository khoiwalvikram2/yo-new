import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import {
  comparisonHint,
  change, chartDays, chartWindow, comparable, compareMinute, comparisonText, dailySeries, firstName, greeting, isRunning, periodName,
  percentChange, previousRange, rangeText, signedMoney, trimZeros, yTicks,
} from './homeModel'

/* IST is UTC+5:30, so an IST day starts at 18:30 UTC the day before. */
const TODAY = { dateFrom: '2026-12-04T18:30:00.000Z', dateTo: '2026-12-05T18:29:59.999Z' } // 5 Dec, the store's "today"
const NOVEMBER = { dateFrom: '2026-10-31T18:30:00.000Z', dateTo: '2026-11-30T18:29:59.999Z' } // the store's "last month"
const NINE_AM = Date.parse('2026-12-05T03:30:00.000Z') // 5 Dec, 9:00 AM IST

describe('homeModel', () => {
  test('previousRange is the window of the same length before this one', () => {
    const prev = previousRange({ dateFrom: '2026-12-03T00:00:00.000Z', dateTo: '2026-12-04T00:00:00.000Z' }, NINE_AM)
    assert.deepEqual(prev, { dateFrom: '2026-12-02T00:00:00.000Z', dateTo: '2026-12-03T00:00:00.000Z' })
  })

  test('previousRange of a window still running ends at the same IST time of the earlier day', () => {
    // At 9 AM, "today" is compared with yesterday from midnight to 9 AM, not with the whole of yesterday.
    assert.deepEqual(previousRange(TODAY, NINE_AM), { dateFrom: '2026-12-03T18:30:00.000Z', dateTo: '2026-12-04T03:30:00.000Z' })
  })

  test('previousRange of a finished window steps back whole days', () => {
    assert.deepEqual(previousRange(NOVEMBER, NINE_AM), { dateFrom: '2026-10-01T18:30:00.000Z', dateTo: '2026-10-31T18:29:59.999Z' })
  })

  test('percentChange has nothing to say without a previous figure', () => {
    assert.equal(percentChange(110, 100), 10)
    assert.equal(percentChange(50, -100), 150)
    assert.equal(percentChange(5, 0), undefined)
    assert.equal(percentChange(5, undefined), undefined)
  })

  test('change gives a percent, or "new" when the earlier figure is under 1% of this one', () => {
    assert.deepEqual(change(110, 100), { percent: 10, down: false })
    assert.deepEqual(change(90, 100), { percent: -10, down: true })
    assert.deepEqual(change(50000, 10), { percent: null, down: false })
    assert.deepEqual(change(-50000, 10), { percent: null, down: true })
    assert.deepEqual(change(5000, 0), { percent: null, down: false })
    assert.equal(change(0, 0), undefined)
    assert.equal(change(5, undefined), undefined)
    assert.equal(change(undefined, 5), undefined)
  })

  test('dailySeries fills a missing day with 0 and keeps the day order', () => {
    const out = dailySeries([{ date: '2026-12-02T00:00:00Z', ngr: 7 }, { date: '2026-12-04', ngr: 3 }], ['2026-12-02', '2026-12-03', '2026-12-04'], (p) => p.ngr)
    assert.deepEqual(out, [7, 0, 3])
  })

  test('chartDays is 14, or the period when it is longer', () => {
    assert.equal(chartDays({ dateFrom: '2026-12-04T00:00:00Z', dateTo: '2026-12-04T23:59:59Z' }), 14)
    assert.equal(chartDays({ dateFrom: '2026-11-05T00:00:00Z', dateTo: '2026-12-04T23:59:59Z' }), 30)
  })

  test('chartWindow ends on the period\'s last IST day, or on today while the period runs past it', () => {
    const november = chartWindow(NOVEMBER, '2026-12-05')
    assert.equal(november.days.length, 30)
    assert.equal(november.days[0], '2026-11-01')
    assert.equal(november.days[29], '2026-11-30')
    assert.deepEqual(november.range, NOVEMBER)

    const today = chartWindow(TODAY, '2026-12-05')
    assert.equal(today.days.length, 14)
    assert.equal(today.days[0], '2026-11-22')
    assert.equal(today.days[13], '2026-12-05')
    assert.deepEqual(today.range, { dateFrom: '2026-11-21T18:30:00.000Z', dateTo: '2026-12-05T18:29:59.999Z' })

    // A custom range that ends next week draws up to today, and moves with it.
    const ahead = { dateFrom: '2026-12-01T18:30:00.000Z', dateTo: '2026-12-10T18:29:59.999Z' }
    assert.equal(chartWindow(ahead, '2026-12-05').days.at(-1), '2026-12-05')
    assert.equal(chartWindow(ahead, '2026-12-06').days.at(-1), '2026-12-06')
  })

  test('a period is named by its preset, or by its IST dates when the control has no button for it', () => {
    assert.equal(rangeText(NOVEMBER, 2026), '1 Nov – 30 Nov')
    assert.equal(rangeText(TODAY, 2026), '5 Dec')
    assert.equal(rangeText(NOVEMBER, 2027), '1 Nov 2026 – 30 Nov 2026')
    assert.equal(periodName('today', TODAY), 'Today')
    assert.equal(periodName('lastMonth', NOVEMBER), 'Last month')
    assert.equal(periodName('custom', { dateFrom: '2026-11-02T18:30:00.000Z', dateTo: '2026-11-09T18:29:59.999Z' }), '3 Nov – 9 Nov')
  })

  test('the comparison names the earlier window it was measured against', () => {
    assert.equal(comparisonText('today', previousRange(TODAY, NINE_AM)), 'vs yesterday')
    assert.equal(comparisonText('last7days', TODAY), 'vs previous 7 days')
    assert.equal(comparisonText('lastMonth', previousRange(NOVEMBER, NINE_AM)), 'vs 2 Oct – 31 Oct')
    assert.equal(comparisonText('yesterday', { dateFrom: '2026-12-02T18:30:00.000Z', dateTo: '2026-12-03T18:29:59.999Z' }), 'vs 3 Dec')
  })

  test('greeting follows the hour (evening until 4:59) and firstName takes the first word', () => {
    assert.equal(greeting(0), 'Good evening')
    assert.equal(greeting(4), 'Good evening')
    assert.equal(greeting(5), 'Good morning')
    assert.equal(greeting(9), 'Good morning')
    assert.equal(greeting(14), 'Good afternoon')
    assert.equal(greeting(21), 'Good evening')
    assert.equal(firstName('aarav mehta'), 'Aarav')
    assert.equal(firstName(undefined), '')
  })

  test('signedMoney never prints a sign on a figure that rounds to nothing', () => {
    assert.equal(signedMoney(-0.3, '₹', 'indian'), '₹0')
    assert.equal(signedMoney(0, '₹', 'indian'), '₹0')
    assert.equal(signedMoney(-45200, '₹', 'indian'), '−₹45,200')
    assert.equal(signedMoney(45200, '₹', 'indian', true), '+₹45,200')
    assert.equal(signedMoney(45200, '₹', 'indian'), '₹45,200')
  })

  test('yTicks gives a few round values inside the range', () => {
    const ticks = yTicks([12, 95], (v) => String(v))
    assert.ok(ticks.length >= 2 && ticks.length <= 5)
    assert.ok(ticks.every((t) => t.value >= 12 && t.value <= 95))
  })

  test('trimZeros drops only the zeros after a decimal point', () => {
    assert.equal(trimZeros('0'), '0')
    assert.equal(trimZeros('100'), '100')
    assert.equal(trimZeros('4.90'), '4.9')
    assert.equal(trimZeros('12.00'), '12')
    assert.equal(trimZeros('1,20,000'), '1,20,000')
  })

  test('a period is running until its last millisecond has passed', () => {
    assert.equal(isRunning(TODAY, NINE_AM), true)
    assert.equal(isRunning(NOVEMBER, NINE_AM), false)
    assert.equal(isRunning(TODAY, Date.parse(TODAY.dateTo) + 1), false)
  })

  test('"today" after its end (past midnight, before the store moves) compares with the day before', () => {
    const prev = previousRange(TODAY, Date.parse(TODAY.dateTo) + 1)
    assert.equal(comparisonText('today', prev, false), 'vs the day before')
    assert.equal(comparisonText('today', previousRange(TODAY, NINE_AM), true), 'vs yesterday')
  })

  test('an earlier window under a minute long is nothing to compare with', () => {
    assert.equal(comparable(previousRange(TODAY, Date.parse(TODAY.dateFrom) + 20_000)), false)
    assert.equal(comparable(previousRange(TODAY, NINE_AM)), true)
  })

  test('the comparison moves in five-minute steps, so the earlier window is not refetched every minute', () => {
    assert.equal(compareMinute(Date.parse('2026-12-05T03:34:59.000Z')), Date.parse('2026-12-05T03:30:00.000Z'))
    assert.equal(compareMinute(Date.parse('2026-12-05T03:35:00.000Z')), Date.parse('2026-12-05T03:35:00.000Z'))
  })
})

describe('comparisonHint', () => {
  test('a running period explains its short comparison; a finished one needs none', () => {
    assert.equal(comparisonHint('today', true), 'Compared with yesterday up to this time of day')
    assert.equal(comparisonHint('last7days', true), 'Compared with the period before, up to the same point')
    assert.equal(comparisonHint('today', false), undefined)
  })
})
