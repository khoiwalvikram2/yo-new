import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import {
  ALL_STATUSES_TAB,
  accountTail,
  amountDecimals,
  formatWaiting,
  moneyUnits,
  nextOpenAfter,
  pendingLine,
  queuePage,
  rangeSummary,
  statusFromTab,
  statusTab,
  waitingMinutes,
  waitLevel,
} from './queueModel'

describe('queue status tabs', () => {
  test('name the empty status (every request) by a tab value of its own, and read it back', () => {
    assert.equal(statusTab(''), ALL_STATUSES_TAB)
    assert.equal(statusTab('PENDING'), 'PENDING')
    assert.equal(statusFromTab(ALL_STATUSES_TAB), '')
    assert.equal(statusFromTab('FAILED'), 'FAILED')
  })
})

describe('waiting time', () => {
  const NOW = Date.parse('2026-12-05T10:00:00.000Z')

  test('counts whole minutes since the request was made, never below zero or for a bad date', () => {
    assert.equal(waitingMinutes('2026-12-05T09:08:30.000Z', NOW), 51)
    assert.equal(waitingMinutes('2026-12-05T10:00:40.000Z', NOW), 0, 'a clock a little ahead is not negative')
    assert.ok(Number.isNaN(waitingMinutes('not a date', NOW)))
  })

  test('reads as minutes, then hours and minutes, then days and hours', () => {
    assert.equal(formatWaiting(0), 'Under 1 min')
    assert.equal(formatWaiting(52), '52 min')
    assert.equal(formatWaiting(60), '1 h')
    assert.equal(formatWaiting(185), '3 h 5 min')
    assert.equal(formatWaiting(1440), '1 d')
    assert.equal(formatWaiting(1440 * 2 + 125), '2 d 2 h')
    assert.equal(formatWaiting(Number.NaN), '—')
  })
})

describe('amounts and accounts', () => {
  test('shows paise only when an amount has them, and groups rupees the Indian way', () => {
    assert.equal(amountDecimals(12500), 0)
    assert.equal(amountDecimals(1250.5), 2)
    assert.equal(amountDecimals(1250.001), 0, 'below a paisa is not shown')
    assert.equal(moneyUnits('INR'), 'indian')
    assert.equal(moneyUnits('USD'), 'western')
    assert.equal(moneyUnits(undefined), 'indian')
  })

  test('keeps the last four characters of an account number, and nothing for none', () => {
    assert.equal(accountTail('90000770000077'), '0077')
    assert.equal(accountTail(' 123 '), '123')
    assert.equal(accountTail(''), '')
    assert.equal(accountTail(undefined), '')
  })

  test('says how many requests are pending once the count is known', () => {
    assert.equal(pendingLine(4), 'Payments · 4 waiting')
    assert.equal(pendingLine(1200), 'Payments · 1,200 waiting')
    assert.equal(pendingLine(0), 'Payments · all clear')
    assert.equal(pendingLine(undefined), 'Payments')
  })

  test('sums up a page of the list as its range and the total, without the filler words', () => {
    assert.equal(rangeSummary({ range: '1–10', total: 25 }), '1–10 of 25')
    assert.equal(rangeSummary({ range: '1', total: 1200 }), '1 of 1,200')
  })
})

describe('the split queue', () => {
  test('waits read plain under an hour, amber from an hour, red from a day', () => {
    assert.equal(waitLevel(0), 'ok')
    assert.equal(waitLevel(59), 'ok')
    assert.equal(waitLevel(60), 'late')
    assert.equal(waitLevel(1439), 'late')
    assert.equal(waitLevel(1440), 'old')
    assert.equal(waitLevel(Number.NaN), 'ok')
  })

  test('after an action the next open request after it opens, else the first before it, else none', () => {
    const rows = [{ id: 'a', open: true }, { id: 'b', open: true }, { id: 'c', open: false }, { id: 'd', open: true }]
    const isOpen = (row: { open: boolean }) => row.open
    assert.equal(nextOpenAfter(rows, 'b', isOpen)?.id, 'd')
    assert.equal(nextOpenAfter(rows, 'd', isOpen)?.id, 'a')
    assert.equal(nextOpenAfter([{ id: 'a', open: true }], 'a', isOpen), null)
    assert.equal(nextOpenAfter(rows, 'gone', isOpen)?.id, 'a')
  })

  test('the pager reads the range, and says when there is a page before or after', () => {
    assert.deepEqual(queuePage(86, 2, 20), { range: '21–40 of 86', pages: 5, hasPrev: true, hasNext: true, nextCount: 20 })
    assert.deepEqual(queuePage(86, 5, 20), { range: '81–86 of 86', pages: 5, hasPrev: true, hasNext: false, nextCount: 0 })
    assert.deepEqual(queuePage(46, 2, 20), { range: '21–40 of 46', pages: 3, hasPrev: true, hasNext: true, nextCount: 6 })
    assert.deepEqual(queuePage(8, 1, 20), { range: '8 of 8', pages: 1, hasPrev: false, hasNext: false, nextCount: 0 })
    assert.deepEqual(queuePage(0, 1, 20), { range: '0 of 0', pages: 1, hasPrev: false, hasNext: false, nextCount: 0 })
  })
})
