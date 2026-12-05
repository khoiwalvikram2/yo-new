import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { chartDays, dailySeries, firstName, greeting, percentChange, previousRange, trimZeros, yTicks } from './homeModel'

describe('homeModel', () => {
  test('previousRange is the window of the same length before this one', () => {
    const prev = previousRange({ dateFrom: '2026-12-03T00:00:00.000Z', dateTo: '2026-12-04T00:00:00.000Z' })
    assert.deepEqual(prev, { dateFrom: '2026-12-02T00:00:00.000Z', dateTo: '2026-12-03T00:00:00.000Z' })
  })

  test('percentChange has nothing to say without a previous figure', () => {
    assert.equal(percentChange(110, 100), 10)
    assert.equal(percentChange(50, -100), 150)
    assert.equal(percentChange(5, 0), undefined)
    assert.equal(percentChange(5, undefined), undefined)
  })

  test('dailySeries fills a missing day with 0 and keeps the day order', () => {
    const out = dailySeries([{ date: '2026-12-02T00:00:00Z', ngr: 7 }, { date: '2026-12-04', ngr: 3 }], ['2026-12-02', '2026-12-03', '2026-12-04'], (p) => p.ngr)
    assert.deepEqual(out, [7, 0, 3])
  })

  test('chartDays is 14, or the period when it is longer', () => {
    assert.equal(chartDays({ dateFrom: '2026-12-04T00:00:00Z', dateTo: '2026-12-04T23:59:59Z' }), 14)
    assert.equal(chartDays({ dateFrom: '2026-11-05T00:00:00Z', dateTo: '2026-12-04T23:59:59Z' }), 30)
  })

  test('greeting follows the hour and firstName takes the first word', () => {
    assert.equal(greeting(9), 'Good morning')
    assert.equal(greeting(14), 'Good afternoon')
    assert.equal(greeting(21), 'Good evening')
    assert.equal(firstName('aarav mehta'), 'Aarav')
    assert.equal(firstName(undefined), '')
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
})
