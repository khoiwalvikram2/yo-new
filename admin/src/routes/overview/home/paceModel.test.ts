import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'
import { activeProducts, bucketFor, cumulative, hold, periodWords, quiet, sameTimeChange, slotLabels, type PacePoint } from './paceModel'

dayjs.extend(utc)
dayjs.extend(timezone)

const point = (o: Partial<PacePoint>): PacePoint => ({
  at: '2026-12-16T00:00:00.000Z', turnover: 0, ggr: 0, ngr: 0, deposits: 0, withdrawals: 0, sportsGGR: 0, casinoGGR: 0, matkaGGR: 0,
  depositCount: 0, withdrawalCount: 0, firstDeposits: 0, newPlayers: 0, bets: 0, activePlayers: 0, returningPlayers: 0, ...o,
})

describe('paceModel', () => {
  test('cumulative adds up the slots and treats a missing figure as nothing', () => {
    assert.deepEqual(cumulative([point({ ngr: 100 }), point({ ngr: null }), point({ ngr: -30 })], 'ngr'), [100, 100, 70])
  })

  test('sameTimeChange: no percent when the earlier figure is 0, null when a side is missing', () => {
    assert.deepEqual(sameTimeChange(150, 100), { money: 50, pct: 50 })
    assert.deepEqual(sameTimeChange(0, 0), { money: 0, pct: null })
    assert.deepEqual(sameTimeChange(500, 0), { money: 500, pct: null })
    assert.equal(sameTimeChange(null, 100), null)
    assert.deepEqual(sameTimeChange(-50, -100), { money: 50, pct: 50 })
  })

  test('hold is GGR over turnover, null when nothing was staked', () => {
    assert.equal(hold(50, 1000), 5)
    assert.equal(hold(50, 0), null)
    assert.equal(hold(null, 1000), null)
  })

  test('slotLabels: 24 IST hours for a day, 7 days for a week', () => {
    const day = slotLabels('HOUR', { from: '2026-12-15T18:30:00.000Z', to: '2026-12-16T18:30:00.000Z' }, 'Asia/Kolkata')
    assert.equal(day.axis.length, 24)
    assert.equal(day.axis[0], '00:00')
    assert.equal(day.axis[18], '18:00')
    assert.equal(day.names[23], '23:00–24:00')
    const week = slotLabels('DAY', { from: '2026-12-09T18:30:00.000Z', to: '2026-12-16T18:30:00.000Z' }, 'Asia/Kolkata')
    assert.deepEqual([week.axis.length, week.axis[0], week.names[6]], [7, '10 Dec', 'Wed 16 Dec'])
  })

  test('bucketFor: hours up to two days, days beyond', () => {
    assert.equal(bucketFor({ dateFrom: '2026-12-15T18:30:00.000Z', dateTo: '2026-12-16T18:29:59.999Z' }), 'HOUR')
    assert.equal(bucketFor({ dateFrom: '2026-12-09T18:30:00.000Z', dateTo: '2026-12-16T18:29:59.999Z' }), 'DAY')
  })

  test('a running Today compares with yesterday by the same time', () => {
    assert.equal(periodWords('today', true, '18:34').vs, 'vs yesterday by 18:34')
    assert.equal(periodWords('today', true, '18:34').prev, 'Yesterday by 18:34')
    assert.equal(periodWords('today', true, '18:34').prevName, 'Yesterday')
    assert.equal(periodWords('last7days', true, '18:34').vs, 'vs previous 7 days')
  })

  test('quiet: every named figure is 0 so far', () => {
    assert.equal(quiet(point({}), ['turnover', 'ggr']), true)
    assert.equal(quiet(point({ ggr: 5 }), ['turnover', 'ggr']), false)
    assert.equal(quiet(undefined, ['ggr']), false)
  })

  test('activeProducts keeps products with bets now or before and drops the idle ones', () => {
    const row = (product: string, bets: number) => ({ product, turnover: 0, ggr: 0, bets, players: 0 })
    const rows = activeProducts({
      current: { from: '', to: '', points: [], totals: point({}), products: [row('sports', 3), row('casino', 0), row('matka', 0)] },
      previous: { from: '', to: '', points: [], totals: point({}), products: [row('sports', 1), row('casino', 2), row('matka', 0)] },
    })
    assert.deepEqual(rows.map((r) => r.product), ['sports', 'casino'])
  })
})
