/**
 * dashboardPace's slots and windows (dashboard rethink, Review Focus 3): IST hour and day boundaries, the current
 * and previous windows, the "by now" cut, and the longest spans. Pure; no database.
 *   node --test --import tsx src/services/__tests__/dashboardPaceSlots.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { paceWindows, slotStart } from '../dashboardPaceSlots.js'

const IST = 'Asia/Kolkata'

describe('slotStart', () => {
  it('puts 23:59:59.999 IST in that day\'s 23:00 slot and 00:00 IST in the next day', () => {
    assert.equal(slotStart('2026-12-16T18:29:59.999Z', 'HOUR', IST), '2026-12-16T17:30:00.000Z')
    assert.equal(slotStart('2026-12-16T18:30:00.000Z', 'HOUR', IST), '2026-12-16T18:30:00.000Z')
    assert.equal(slotStart('2026-12-16T18:29:59.999Z', 'DAY', IST), '2026-12-15T18:30:00.000Z')
    assert.equal(slotStart('2026-12-16T18:30:00.000Z', 'DAY', IST), '2026-12-16T18:30:00.000Z')
  })

  it('keeps hours whole in UTC', () => {
    assert.equal(slotStart('2026-12-16T10:59:00.000Z', 'HOUR', 'UTC'), '2026-12-16T10:00:00.000Z')
  })
})

describe('paceWindows', () => {
  // Today (16 Dec, IST) at 18:34 IST.
  const today = { dateFrom: '2026-12-15T18:30:00.000Z', dateTo: '2026-12-16T18:29:59.999Z' }
  const now = new Date('2026-12-16T13:04:00.000Z')

  it('Today by hour: 19 slots so far, all 24 of yesterday, and yesterday cut at 18:34', () => {
    const w = paceWindows(today, 'HOUR', IST, now)
    assert.equal(w.currentSlots.length, 19)
    assert.equal(w.currentSlots[0], '2026-12-15T18:30:00.000Z')
    assert.equal(w.currentSlots[18], '2026-12-16T12:30:00.000Z')
    assert.equal(w.previousSlots.length, 24)
    assert.equal(w.previousSlots[0], '2026-12-14T18:30:00.000Z')
    assert.equal(w.previousSlots[23], '2026-12-15T17:30:00.000Z')
    assert.equal(w.start.toISOString(), '2026-12-15T18:30:00.000Z')
    assert.equal(w.end.toISOString(), '2026-12-16T18:30:00.000Z')
    assert.equal(w.previousStart.toISOString(), '2026-12-14T18:30:00.000Z')
    assert.equal(w.cut.toISOString(), now.toISOString())
    assert.equal(w.sameTimeEnd.toISOString(), '2026-12-15T13:04:00.000Z')
  })

  it('7 days by day: 7 slots and the 7 before them', () => {
    const w = paceWindows({ dateFrom: '2026-12-09T18:30:00.000Z', dateTo: '2026-12-16T18:29:59.999Z' }, 'DAY', IST, now)
    assert.equal(w.currentSlots.length, 7)
    assert.equal(w.previousSlots.length, 7)
    assert.equal(w.previousSlots[0], '2026-12-02T18:30:00.000Z')
    assert.equal(w.currentSlots[6], '2026-12-15T18:30:00.000Z')
  })

  it('a window wholly past has every slot, and its same-time cut is the whole previous window', () => {
    const w = paceWindows({ dateFrom: '2026-12-01T18:30:00.000Z', dateTo: '2026-12-02T18:29:59.999Z' }, 'HOUR', IST, now)
    assert.equal(w.currentSlots.length, 24)
    assert.equal(w.cut.toISOString(), '2026-12-02T18:29:59.999Z')
    assert.equal(w.sameTimeEnd.toISOString(), '2026-12-01T18:29:59.999Z')
  })

  it('floors the start and ceils the end to whole slots', () => {
    const w = paceWindows({ dateFrom: '2026-12-16T03:10:00.000Z', dateTo: '2026-12-16T05:10:00.000Z' }, 'HOUR', IST, now)
    assert.equal(w.start.toISOString(), '2026-12-16T02:30:00.000Z')
    assert.equal(w.end.toISOString(), '2026-12-16T05:30:00.000Z')
    assert.equal(w.previousSlots.length, 3)
  })

  it('refuses an hourly span over 48 h and a daily one over 92 days, as bad input', () => {
    assert.throws(
      () => paceWindows({ dateFrom: '2026-12-14T00:30:00.000Z', dateTo: '2026-12-16T01:00:00.000Z' }, 'HOUR', IST, now),
      (e: any) => e.extensions?.code === 'BAD_USER_INPUT',
    )
    assert.doesNotThrow(() => paceWindows({ dateFrom: '2026-12-14T18:30:00.000Z', dateTo: '2026-12-16T18:29:59.999Z' }, 'HOUR', IST, now))
    assert.throws(
      () => paceWindows({ dateFrom: '2026-09-01T18:30:00.000Z', dateTo: '2026-12-16T18:29:59.999Z' }, 'DAY', IST, now),
      (e: any) => e.extensions?.code === 'BAD_USER_INPUT',
    )
  })

  it('refuses a missing or reversed range', () => {
    assert.throws(() => paceWindows({ dateFrom: 'nope', dateTo: today.dateTo }, 'HOUR', IST, now), /dateFrom/)
    assert.throws(() => paceWindows({ dateFrom: today.dateTo, dateTo: today.dateFrom }, 'HOUR', IST, now), /before/)
  })
})
