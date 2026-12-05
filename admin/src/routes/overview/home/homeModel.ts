/* The Overview dashboard's arithmetic, kept out of the component: windows, changes, series and their names.
   Everything here works on figures the page's own queries already return; nothing is made up. */
import dayjs from 'dayjs'
import { formatMoney, type MoneyUnits } from '@/ui/components/Money'
import { DEFAULT_ADMIN_TZ, nowIST } from '@/shared/utils/date'
import type { DateRangePreset } from '@/state/dashboardStore'

export interface IsoRange {
  dateFrom: string
  dateTo: string
}

export interface TrendDay {
  date: string
  ngr?: number
  activePlayers?: number
  deposits?: number
  withdrawals?: number
}

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()
const istDay = (instant: string) => dayjs(instant).tz(DEFAULT_ADMIN_TZ)

/**
 * The window the figures are compared with: as long as this one, just before it. The store's ranges run from a
 * day's first millisecond to its last, so those step back whole days. A window still running (it ends after
 * `now`, as "today" does) is compared up to the same time of the earlier window, so 9 AM is not set against
 * the whole of yesterday.
 */
export function previousRange(range: IsoRange, now: number): IsoRange {
  const from = Date.parse(range.dateFrom)
  const to = Date.parse(range.dateTo)
  const span = to - from
  const step = (span + 1) % DAY === 0 ? span + 1 : span
  const end = Math.min(to, Math.max(from, now))
  return { dateFrom: iso(from - step), dateTo: iso(end - step) }
}

/** A period is still running while its last millisecond is ahead of `now` ("today", or a range ending today). */
export function isRunning(range: IsoRange, now: number): boolean {
  return now < Date.parse(range.dateTo)
}

/** An earlier window under a minute long (just after midnight) holds nothing worth comparing with. */
export function comparable(previous: IsoRange): boolean {
  return Date.parse(previous.dateTo) - Date.parse(previous.dateFrom) >= 60_000
}

const FIVE_MINUTES = 300_000
/** The time a running comparison is measured to, in five-minute steps, so the earlier window is asked for twelve
 *  times an hour rather than every minute. */
export function compareMinute(now: number): number {
  return now - (now % FIVE_MINUTES)
}

/** The change from `previous` to `current` in percent; undefined when there is nothing to compare with. */
export function percentChange(current: number, previous: number | undefined): number | undefined {
  if (previous === undefined || !Number.isFinite(previous) || previous === 0) return undefined
  return ((current - previous) / Math.abs(previous)) * 100
}

/** A change pill's content: a percent, or `null` for "new" when the earlier figure was next to nothing. */
export interface Change {
  percent: number | null
  down: boolean
}

/** How a figure moved. Against an earlier figure under 1% of it, a percent says nothing ("↑ 49,999%"), so it is "new". */
export function change(current: number | undefined, previous: number | undefined): Change | undefined {
  if (current === undefined || previous === undefined || !Number.isFinite(current) || !Number.isFinite(previous)) return undefined
  if (current === previous) return previous === 0 ? undefined : { percent: 0, down: false }
  const down = current < previous
  if (Math.abs(previous) < Math.abs(current) / 100) return { percent: null, down }
  return { percent: percentChange(current, previous) ?? 0, down }
}

/** One value per day key (oldest first); a day the server sent nothing for, inside an answer that has days, is 0. */
export function dailySeries(points: readonly TrendDay[], days: readonly string[], pick: (p: TrendDay) => number | undefined): number[] {
  const byDay = new Map(points.map((p) => [String(p.date).slice(0, 10), p]))
  return days.map((day) => {
    const point = byDay.get(day)
    return point ? Number(pick(point) ?? 0) : 0
  })
}

/** How many days the charts draw: the last 14, or the whole period when it is longer. */
export function chartDays(range: IsoRange): number {
  const span = Math.round((new Date(range.dateTo).getTime() - new Date(range.dateFrom).getTime()) / DAY)
  return Math.max(14, span)
}

/** The charts' days (IST keys, oldest first) and their query window: they end on the period's last day, or on
 *  `today` (an IST day key) while the period runs past it. */
export function chartWindow(period: IsoRange, today: string): { days: string[]; range: IsoRange } {
  const span = chartDays(period)
  const periodEnd = istDay(period.dateTo).format('YYYY-MM-DD')
  const last = dayjs.tz(periodEnd < today ? periodEnd : today, DEFAULT_ADMIN_TZ)
  const first = last.subtract(span - 1, 'day')
  return {
    days: Array.from({ length: span }, (_, i) => first.add(i, 'day').format('YYYY-MM-DD')),
    range: { dateFrom: first.startOf('day').toDate().toISOString(), dateTo: last.endOf('day').toDate().toISOString() },
  }
}

/** "1 Nov – 30 Nov", or "5 Dec" for one day, in IST; the year only when it is not `year`. */
export function rangeText(range: IsoRange, year = nowIST().year()): string {
  const from = istDay(range.dateFrom)
  const to = istDay(range.dateTo)
  const day = (d: dayjs.Dayjs) => d.format(from.year() === year && to.year() === year ? 'D MMM' : 'D MMM YYYY')
  return from.isSame(to, 'day') ? day(from) : `${day(from)} – ${day(to)}`
}

const PERIOD_NAME: Partial<Record<DateRangePreset, string>> = {
  today: 'Today',
  yesterday: 'Yesterday',
  lastWeek: 'Last week',
  last7days: 'Last 7 days',
  last30days: 'Last 30 days',
  thisMonth: 'This month',
  lastMonth: 'Last month',
}

/** The period's name: the preset's, or a custom range's dates. */
export function periodName(preset: DateRangePreset, period: IsoRange): string {
  return PERIOD_NAME[preset] ?? rangeText(period)
}

const COMPARISON: Partial<Record<DateRangePreset, string>> = {
  today: 'vs yesterday',
  last7days: 'vs previous 7 days',
  last30days: 'vs previous 30 days',
}

/** What a change pill compares with: the three periods the control offers by name, any other by its dates.
 *  "Today" once it has ended (past midnight, before the store moves on) was a whole day: compared with the day before. */
export function comparisonText(preset: DateRangePreset, previous: IsoRange, running = true): string {
  if (preset === 'today' && !running) return 'vs the day before'
  return COMPARISON[preset] ?? `vs ${rangeText(previous)}`
}

/** The fuller words behind a short comparison, for its tooltip: a running period is compared up to the same time. */
export function comparisonHint(preset: DateRangePreset, running: boolean): string | undefined {
  if (!running) return undefined
  if (preset === 'today') return 'Compared with yesterday up to this time of day'
  return 'Compared with the period before, up to the same point'
}

/** Evening runs on past midnight to 4:59, as a late shift would say it. */
export function greeting(hour: number): string {
  if (hour < 5) return 'Good evening'
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

/** "Aarav Mehta" -> "Aarav"; a login name such as "aarav_01" stays whole. */
export function firstName(name: string | undefined | null): string {
  const first = (name ?? '').trim().split(/\s+/)[0]
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : ''
}

/** An amount in full with its sign in front of the symbol; a figure that rounds to nothing has no sign. `plus`
 *  writes "+" on a gain too, as the day tips do. */
export function signedMoney(v: number, symbol: string, units: MoneyUnits, plus = false): string {
  const m = formatMoney(v, { units })
  const sign = m.negative ? '−' : plus && /[1-9]/.test(m.digits) ? '+' : ''
  return `${sign}${symbol}${m.digits}`
}

/** The y-axis labels: four round steps over the series, in the page's own short money form. */
export function yTicks(values: readonly number[], label: (v: number) => string): { value: number; label: string }[] {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  if (!Number.isFinite(lo) || hi <= lo) return [{ value: hi || 0, label: label(hi || 0) }]
  const raw = (hi - lo) / 3
  const power = 10 ** Math.floor(Math.log10(raw))
  // The largest round step that still gives at least three labels.
  const step = ([5, 2.5, 2, 1].find((m) => m * power <= raw) ?? 1) * power
  const first = Math.ceil(lo / step) * step
  const ticks: { value: number; label: string }[] = []
  for (let v = first; v <= hi + 1e-9 && ticks.length < 5; v += step) ticks.push({ value: v, label: label(v) })
  return ticks
}

/** "4.90" → "4.9", "12.00" → "12"; whole numbers ("0", "100") stay as they are. */
export function trimZeros(digits: string): string {
  return digits.includes('.') ? digits.replace(/0+$/, '').replace(/\.$/, '') : digits
}
