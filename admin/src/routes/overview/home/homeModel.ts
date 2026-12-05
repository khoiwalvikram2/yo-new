/* The Overview dashboard's arithmetic, kept out of the component: windows, changes and series. Everything here
   works on figures the page's own queries already return; nothing is estimated. */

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

/** The window of the same length that ends where this one starts (what the Overview's KPI cards compare with). */
export function previousRange(range: IsoRange): IsoRange {
  const from = new Date(range.dateFrom).getTime()
  const to = new Date(range.dateTo).getTime()
  return { dateFrom: new Date(from - (to - from)).toISOString(), dateTo: new Date(from).toISOString() }
}

/** The change from `previous` to `current` in percent; undefined when there is nothing to compare with. */
export function percentChange(current: number, previous: number | undefined): number | undefined {
  if (previous === undefined || !Number.isFinite(previous) || previous === 0) return undefined
  return ((current - previous) / Math.abs(previous)) * 100
}

/** One value per day key (oldest first); a day the server sent nothing for is 0, so it draws as a quiet day. */
export function dailySeries(points: readonly TrendDay[], days: readonly string[], pick: (p: TrendDay) => number | undefined): number[] {
  const byDay = new Map(points.map((p) => [String(p.date).slice(0, 10), p]))
  return days.map((day) => {
    const point = byDay.get(day)
    return point ? Number(pick(point) ?? 0) : 0
  })
}

/** The window the charts draw: the last 14 days, or the whole period when it is longer. */
export function chartDays(range: IsoRange): number {
  const span = Math.round((new Date(range.dateTo).getTime() - new Date(range.dateFrom).getTime()) / 86_400_000)
  return Math.max(14, span)
}

export function greeting(hour: number): string {
  if (hour < 5) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

/** "Aarav Mehta" -> "Aarav"; a login name such as "aarav_01" stays whole. */
export function firstName(name: string | undefined | null): string {
  const first = (name ?? '').trim().split(/\s+/)[0]
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : ''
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
