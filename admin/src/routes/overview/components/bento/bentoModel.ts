import { hourLabel } from '../insightFormat'

/* The Bento tiles' arithmetic (Players and Agents tabs): shares, bar fills, the busiest hour and weekday, the
   heatmap's grid and a sparkline's points. Only figures the API gave go in. */

/** part ÷ whole as a whole percent ("16%"); "—" when the whole is 0, as a share of nothing says nothing. */
export const shareText = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—')

/** A bar's fill in percent, 0..100; 0 when the whole is 0. */
export const fillOf = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0)

/** A count against the earlier one: "+26 · +12.1%", "−50 · −4.0%"; the percent only when the earlier count was not 0.
 *  null when nothing moved. */
export function countChange(cur: number, prev: number): { text: string; up: boolean } | null {
  const d = cur - prev
  if (d === 0) return null
  const sign = d > 0 ? '+' : '−'
  const pct = prev !== 0 ? ` · ${sign}${Math.abs((d / prev) * 100).toFixed(1)}%` : ''
  return { text: `${sign}${Math.abs(d).toLocaleString('en-IN')}${pct}`, up: d > 0 }
}

/** "21:00–22:00". */
export const hourSpan = (hour: number) => `${hourLabel(hour)}–${hourLabel((hour + 1) % 24)}`

export interface Peaks {
  hour: number
  /** ISO weekday 1 (Mon) .. 7 (Sun). */
  weekday: number
  /** The weekday's share of every bet, 0..1. */
  weekdayShare: number
}

/** The busiest IST hour and weekday by bets, and that weekday's share of all bets; null when nobody bet. */
export function peaks(hourly: readonly { hour: number; bets: number }[], weekdays: readonly { weekday: number; bets: number }[]): Peaks | null {
  const total = weekdays.reduce((sum, d) => sum + d.bets, 0)
  if (total <= 0 || !hourly.some((h) => h.bets > 0)) return null
  const hour = hourly.reduce((best, h) => (h.bets > best.bets ? h : best))
  const day = weekdays.reduce((best, d) => (d.bets > best.bets ? d : best))
  return { hour: hour.hour, weekday: day.weekday, weekdayShare: day.bets / total }
}

/** Bets by weekday row (Mon first) × 24 IST hours; cells outside that are dropped. `max` is the busiest cell. */
export function heatGrid(cells: readonly { weekday: number; hour: number; bets: number }[]): { grid: number[][]; max: number } {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0))
  for (const c of cells) {
    if (c.weekday >= 1 && c.weekday <= 7 && c.hour >= 0 && c.hour <= 23) grid[c.weekday - 1][c.hour] += c.bets
  }
  return { grid, max: Math.max(0, ...grid.flat()) }
}

/** A sparkline's points in a 100 × h box: x spread over `slots`, y on the shared `max` with 2 units kept clear. */
export function sparkPoints(values: readonly number[], slots: number, max: number, h: number): string {
  const top = Math.max(1, max)
  return values.map((v, i) => `${((i / Math.max(1, slots - 1)) * 100).toFixed(2)},${(h - (v / top) * (h - 4) - 2).toFixed(2)}`).join(' ')
}
