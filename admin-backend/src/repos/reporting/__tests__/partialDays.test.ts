/**
 * A past reporting range that starts or ends inside a tenant day (the dashboard's "yesterday until this time"),
 * cut where the days begin: the whole days in between are read from the daily snapshots, the part-days from the
 * bets. Pure functions, no database.
 *   node --test --import tsx src/repos/reporting/__tests__/partialDays.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { addKpiParts, splitAtTenantDays } from '../partialDays.js'

const IST = 'Asia/Kolkata'
/** An instant written in IST, e.g. ist('2025-03-10 09:00'). */
const ist = (text: string) => new Date(`${text.replace(' ', 'T')}+05:30`)
const iso = (d: Date | string | undefined) => (d instanceof Date ? d.toISOString() : String(d))
const shape = (parts: ReturnType<typeof splitAtTenantDays>) =>
  parts?.map((p) => [p.wholeDays ? 'snapshots' : 'bets', iso(p.filter.dateFrom), iso(p.filter.dateTo)])

describe('splitAtTenantDays', () => {
  it('leaves a range of whole days alone: it reads as it always has', () => {
    assert.equal(splitAtTenantDays({ dateFrom: ist('2025-03-08 00:00'), dateTo: ist('2025-03-10 23:59:59.999') }, IST), null)
    assert.equal(splitAtTenantDays({ dateFrom: ist('2025-03-10 00:00'), dateTo: ist('2025-03-10 23:59:59.999') }, IST), null)
  })

  it('leaves date strings alone: the repos read a date string as its whole day', () => {
    assert.equal(splitAtTenantDays({ dateFrom: '2025-03-08', dateTo: '2025-03-10' }, IST), null)
    assert.equal(splitAtTenantDays({ dateFrom: '2025-03-10T03:30:00.000Z', dateTo: '2025-03-10T03:30:00.000Z' }, IST), null)
  })

  it('leaves an open or reversed range alone', () => {
    assert.equal(splitAtTenantDays({ dateFrom: ist('2025-03-10 09:00') }, IST), null)
    assert.equal(splitAtTenantDays({ dateFrom: ist('2025-03-10 09:00'), dateTo: ist('2025-03-10 08:00') }, IST), null)
    assert.equal(splitAtTenantDays({ dateFrom: new Date('nope'), dateTo: ist('2025-03-10 08:00') }, IST), null)
  })

  it('reads "that day until 9 AM" from the bets only', () => {
    assert.deepEqual(shape(splitAtTenantDays({ dateFrom: ist('2025-03-10 00:00'), dateTo: ist('2025-03-10 09:00') }, IST)), [
      ['bets', ist('2025-03-10 00:00').toISOString(), ist('2025-03-10 09:00').toISOString()],
    ])
  })

  it('reads whole days from the snapshots and the last morning from the bets, in date order', () => {
    assert.deepEqual(shape(splitAtTenantDays({ dateFrom: ist('2025-03-08 00:00'), dateTo: ist('2025-03-10 09:00') }, IST)), [
      ['snapshots', ist('2025-03-08 00:00').toISOString(), ist('2025-03-09 23:59:59.999').toISOString()],
      ['bets', ist('2025-03-10 00:00').toISOString(), ist('2025-03-10 09:00').toISOString()],
    ])
  })

  it('reads a first afternoon from the bets too', () => {
    assert.deepEqual(shape(splitAtTenantDays({ dateFrom: ist('2025-03-08 15:00'), dateTo: ist('2025-03-10 09:00') }, IST)), [
      ['bets', ist('2025-03-08 15:00').toISOString(), ist('2025-03-08 23:59:59.999').toISOString()],
      ['snapshots', ist('2025-03-09 00:00').toISOString(), ist('2025-03-09 23:59:59.999').toISOString()],
      ['bets', ist('2025-03-10 00:00').toISOString(), ist('2025-03-10 09:00').toISOString()],
    ])
  })

  it('has no snapshot part when no whole day lies inside', () => {
    assert.deepEqual(shape(splitAtTenantDays({ dateFrom: ist('2025-03-09 15:00'), dateTo: ist('2025-03-10 09:00') }, IST)), [
      ['bets', ist('2025-03-09 15:00').toISOString(), ist('2025-03-09 23:59:59.999').toISOString()],
      ['bets', ist('2025-03-10 00:00').toISOString(), ist('2025-03-10 09:00').toISOString()],
    ])
    assert.deepEqual(shape(splitAtTenantDays({ dateFrom: ist('2025-03-10 15:00'), dateTo: ist('2025-03-10 18:00') }, IST)), [
      ['bets', ist('2025-03-10 15:00').toISOString(), ist('2025-03-10 18:00').toISOString()],
    ])
  })

  it("cuts at the tenant's own midnight", () => {
    // 00:00 to 23:59:59.999 IST is not a whole New York day: there it runs from 14:30 to 14:29:59.999 the next day.
    const parts = splitAtTenantDays({ dateFrom: ist('2025-03-10 00:00'), dateTo: ist('2025-03-10 23:59:59.999') }, 'America/New_York')
    assert.deepEqual(parts?.map((p) => p.wholeDays), [false, false])
    assert.equal(iso(parts?.[0].filter.dateTo), '2025-03-10T03:59:59.999Z')
  })

  it('keeps the rest of the filter on every part', () => {
    const parts = splitAtTenantDays({ tenant: 'wl-a', currency: 'INR', dateFrom: ist('2025-03-08 00:00'), dateTo: ist('2025-03-10 09:00') }, IST)
    for (const p of parts ?? []) assert.deepEqual([p.filter.tenant, p.filter.currency], ['wl-a', 'INR'])
  })
})

describe('addKpiParts', () => {
  const part = (over: Partial<Parameters<typeof addKpiParts>[0][number]>) => ({
    totalStakes: 0, totalPayouts: 0, grossGamingRevenue: 0, netRevenue: 0, holdPercentage: 0,
    betCount: 0, playerCount: 0, activePlayerCount: 0, ...over,
  })

  it('adds the money and the bets, and works the hold out again', () => {
    const sum = addKpiParts([
      part({ totalStakes: 1000, totalPayouts: 600, grossGamingRevenue: 400, netRevenue: 400, holdPercentage: 0.4, betCount: 10 }),
      part({ totalStakes: 100, totalPayouts: 70, grossGamingRevenue: 30, netRevenue: 30, holdPercentage: 0.3, betCount: 2 }),
    ])
    assert.deepEqual(
      [sum.totalStakes, sum.totalPayouts, sum.grossGamingRevenue, sum.netRevenue, sum.betCount],
      [1100, 670, 430, 430, 12],
    )
    assert.equal(sum.holdPercentage, 430 / 1100)
  })

  it('does not add player counts or the open exposure part by part', () => {
    const sum = addKpiParts([
      part({ playerCount: 4, activePlayerCount: 3, totalExposure: 900 }),
      part({ playerCount: 2, activePlayerCount: 2, totalExposure: 500 }),
    ])
    assert.deepEqual([sum.playerCount, sum.activePlayerCount, sum.totalExposure], [4, 3, 900])
  })

  it('gives no exposure to a domain that has none', () => {
    assert.equal('totalExposure' in addKpiParts([part({}), part({})]), false)
  })
})
