/* The new Overview's arithmetic on dashboardPace: running totals, changes against the same point of the previous
   window, hold, and the names of the slots. Everything works on figures the API gave; a null (no money access)
   stays null and is never shown as 0. */
import dayjs from 'dayjs'
import type { DateRangePreset } from '@/state/dashboardStore'

export type Bucket = 'HOUR' | 'DAY'

export interface PacePoint {
  at: string
  turnover: number | null
  ggr: number | null
  ngr: number | null
  deposits: number | null
  withdrawals: number | null
  sportsGGR: number | null
  casinoGGR: number | null
  matkaGGR: number | null
  depositCount: number
  withdrawalCount: number
  firstDeposits: number
  newPlayers: number
  bets: number
  activePlayers: number
  returningPlayers: number
}

export type PaceKey = Exclude<keyof PacePoint, 'at'>

export interface PaceProduct {
  product: string
  turnover: number | null
  ggr: number | null
  bets: number
  players: number
}

export interface PaceWindow {
  from: string
  to: string
  points: PacePoint[]
  totals: PacePoint
  products: PaceProduct[]
}

export interface Pace {
  bucket: Bucket
  current: PaceWindow
  previous: PaceWindow
  previousSameTime: PacePoint
  money: boolean
  leftOut: string[]
}

/** A figure the API gave, or null. */
export const val = (v: number | null | undefined): number | null => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))

/** The running total of one figure over the slots (a missing figure adds nothing). */
export function cumulative(points: readonly PacePoint[], key: PaceKey): number[] {
  let total = 0
  return points.map((p) => (total += val(p[key]) ?? 0))
}

export interface Change {
  money: number
  /** null when the earlier figure is 0: a percent of nothing says nothing. */
  pct: number | null
}

/** How a figure moved from the earlier window up to the same point; null when either side is missing. */
export function sameTimeChange(current: number | null | undefined, previous: number | null | undefined): Change | null {
  const cur = val(current)
  const prev = val(previous)
  if (cur === null || prev === null) return null
  return { money: cur - prev, pct: prev === 0 ? null : ((cur - prev) / Math.abs(prev)) * 100 }
}

/** GGR ÷ turnover in percent; null when nothing was staked or either is missing. */
export function hold(ggr: number | null | undefined, turnover: number | null | undefined): number | null {
  const g = val(ggr)
  const t = val(turnover)
  return g === null || t === null || t === 0 ? null : (g / t) * 100
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Every slot of a window, in the admin's time zone: the axis' short name and the tooltip's full one. */
export function slotLabels(bucket: Bucket, window: Pick<PaceWindow, 'from' | 'to'>, tz: string): { axis: string[]; names: string[] } {
  const from = dayjs(window.from).tz(tz)
  const unit = bucket === 'HOUR' ? 'hour' : 'day'
  const count = Math.max(0, Math.round(dayjs(window.to).diff(dayjs(window.from), unit, true)))
  const slots = Array.from({ length: count }, (_, i) => from.add(i, unit))
  if (bucket === 'HOUR') {
    return {
      axis: slots.map((d) => d.format('HH:00')),
      names: slots.map((d) => `${d.format('HH:00')}–${pad((d.hour() + 1) % 24 || 24)}:00`),
    }
  }
  return { axis: slots.map((d) => d.format('D MMM')), names: slots.map((d) => d.format('ddd D MMM')) }
}

/** The bucket a period is read in: hour by hour up to two days, else day by day. */
export function bucketFor(range: { dateFrom: string; dateTo: string }): Bucket {
  return Date.parse(range.dateTo) - Date.parse(range.dateFrom) <= 48 * 3_600_000 ? 'HOUR' : 'DAY'
}

/** The period's heading and the words for its comparison: `vs` ("vs yesterday by 18:34"), `prev` for a quiet line
 *  ("Yesterday by 18:34: ₹X"), `cur` and `prevName` for a legend. `by` is the time a running Today is compared to. */
export interface PeriodWords {
  head: string
  vs: string
  prev: string
  cur: string
  prevName: string
}

export function periodWords(preset: DateRangePreset, running: boolean, by: string): PeriodWords {
  if (preset === 'today') {
    return running
      ? { head: 'Today, since midnight IST', vs: `vs yesterday by ${by}`, prev: `Yesterday by ${by}`, cur: 'Today', prevName: 'Yesterday' }
      : { head: 'Today', vs: 'vs yesterday', prev: 'Yesterday', cur: 'Today', prevName: 'Yesterday' }
  }
  if (preset === 'yesterday') return { head: 'Yesterday', vs: 'vs the day before', prev: 'The day before', cur: 'Yesterday', prevName: 'The day before' }
  if (preset === 'last7days') return { head: 'Last 7 days', vs: 'vs previous 7 days', prev: 'Previous 7 days', cur: 'Last 7 days', prevName: 'Previous 7 days' }
  if (preset === 'last30days') return { head: 'Last 30 days', vs: 'vs previous 30 days', prev: 'Previous 30 days', cur: 'Last 30 days', prevName: 'Previous 30 days' }
  return { head: 'Selected period', vs: 'vs the period before', prev: 'Period before', cur: 'This period', prevName: 'Period before' }
}

/** True when every one of these figures is 0 (or missing) in the window so far: a quiet block. */
export const quiet = (totals: PacePoint | undefined, keys: readonly PaceKey[]) => !!totals && keys.every((k) => !val(totals[k]))

/** The products worth a row: those that took bets in this window or the one before (a product that is on but has no
 *  markets, like Matka with none set up, is only noise). */
export const activeProducts = (pace: Pick<Pace, 'current' | 'previous'>): PaceProduct[] => {
  const before = new Set(pace.previous.products.filter((p) => p.bets > 0).map((p) => p.product))
  return pace.current.products.filter((p) => p.bets > 0 || before.has(p.product))
}
