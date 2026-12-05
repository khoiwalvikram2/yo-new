import { DateTime } from 'luxon'

/** One stretch of a reporting range: whole tenant days (the daily snapshots) or part of one day (the bets). */
export interface RangePart<F> {
  filter: F
  wholeDays: boolean
}

/**
 * A past range that starts or ends inside a tenant day, cut where the days begin, in date order. A day's snapshot
 * holds the whole day, so "yesterday 00:00 to 09:00" read from the snapshots would count all of yesterday: the
 * part-days are read from the bets, the whole days between them still from the snapshots, so a long earlier
 * window stays cheap. `null` for a range that already runs from a day's first millisecond to a day's last, and
 * for date strings (the repos read a date string as its whole day): those read as they always have.
 */
export function splitAtTenantDays<F extends { dateFrom?: Date | string; dateTo?: Date | string }>(
  filter: F,
  zone: string,
): RangePart<F>[] | null {
  const { dateFrom, dateTo } = filter
  if (!(dateFrom instanceof Date) || !(dateTo instanceof Date) || !(dateFrom <= dateTo)) return null
  const from = DateTime.fromJSDate(dateFrom, { zone })
  const to = DateTime.fromJSDate(dateTo, { zone })
  const startsOnDay = +from === +from.startOf('day')
  const endsOnDay = +to === +to.endOf('day')
  if (startsOnDay && endsOnDay) return null

  const part = (a: DateTime, b: DateTime, wholeDays: boolean): RangePart<F> => ({
    filter: { ...filter, dateFrom: a.toJSDate(), dateTo: b.toJSDate() },
    wholeDays,
  })
  if (from.hasSame(to, 'day')) return [part(from, to, false)]
  const wholeFrom = startsOnDay ? from : from.plus({ days: 1 }).startOf('day')
  const wholeTo = endsOnDay ? to : to.minus({ days: 1 }).endOf('day')
  return [
    ...(startsOnDay ? [] : [part(from, from.endOf('day'), false)]),
    ...(wholeFrom < wholeTo ? [part(wholeFrom, wholeTo, true)] : []),
    ...(endsOnDay ? [] : [part(to.startOf('day'), to, false)]),
  ]
}

interface Kpis {
  totalStakes: number
  totalPayouts: number
  grossGamingRevenue: number
  netRevenue: number
  holdPercentage: number
  betCount: number
  playerCount: number
  activePlayerCount: number
  totalExposure?: number
}

/**
 * One KPI answer from its parts' answers: money and bets add up, the hold is worked out again. A player who bet
 * in two parts is one player, so player counts take the largest part (as the snapshots' MAX of daily counts
 * does). Each part's exposure already includes the current open exposure, so exposure takes the largest part
 * rather than counting that once per part.
 */
export function addKpiParts<K extends Kpis>(parts: readonly K[]): K {
  const sum = (key: keyof Kpis) => parts.reduce((total, p) => total + (p[key] ?? 0), 0)
  const most = (key: keyof Kpis) => Math.max(0, ...parts.map((p) => p[key] ?? 0))
  const totalStakes = sum('totalStakes')
  const ggr = sum('grossGamingRevenue')
  return {
    ...parts[0],
    totalStakes,
    totalPayouts: sum('totalPayouts'),
    grossGamingRevenue: ggr,
    netRevenue: sum('netRevenue'),
    holdPercentage: totalStakes > 0 ? ggr / totalStakes : 0,
    betCount: sum('betCount'),
    playerCount: most('playerCount'),
    activePlayerCount: most('activePlayerCount'),
    ...(parts.some((p) => p.totalExposure !== undefined) ? { totalExposure: most('totalExposure') } : {}),
  }
}
