import { hourLabel } from '../insightFormat'

/* The Bento tiles' arithmetic (Players and Agents tabs): shares, bar fills, the busiest hour and weekday, and the
   heatmap's grid and its arrow keys. Only figures the API gave go in. */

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
  /** The busiest hour's bets, all days together. */
  hourBets: number
  /** ISO weekday 1 (Mon) .. 7 (Sun). */
  weekday: number
  /** The weekday's share of every bet, 0..1. */
  weekdayShare: number
  /** The hour with the fewest bets (the first, on a tie) and its bets. */
  quietHour: number
  quietBets: number
  /** The hour the house kept the most, when any hour kept something; null otherwise (or without GGR rights). */
  ggrHour: number | null
  ggr: number
}

/** The busiest and quietest IST hour and the busiest weekday by bets, and the best GGR hour; null when nobody bet. */
export function peaks(hourly: readonly { hour: number; bets: number; ggr?: number }[], weekdays: readonly { weekday: number; bets: number }[]): Peaks | null {
  const total = weekdays.reduce((sum, d) => sum + d.bets, 0)
  if (total <= 0 || !hourly.some((h) => h.bets > 0)) return null
  const hour = hourly.reduce((best, h) => (h.bets > best.bets ? h : best))
  const low = hourly.reduce((least, h) => (h.bets < least.bets ? h : least))
  const day = weekdays.reduce((best, d) => (d.bets > best.bets ? d : best))
  const kept = hourly.reduce((best, h) => ((h.ggr ?? 0) > (best.ggr ?? 0) ? h : best))
  const ggrHour = (kept.ggr ?? 0) > 0 ? kept.hour : null
  return { hour: hour.hour, hourBets: hour.bets, weekday: day.weekday, weekdayShare: day.bets / total, quietHour: low.hour, quietBets: low.bets, ggrHour, ggr: ggrHour === null ? 0 : kept.ggr ?? 0 }
}

/** Bets (and stakes) by weekday row (Mon first) × 24 IST hours; cells outside that are dropped. `max` is the busiest
 *  cell by bets. */
export function heatGrid(cells: readonly { weekday: number; hour: number; bets: number; stake?: number }[]): { grid: number[][]; stake: number[][]; max: number } {
  const blank = () => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0))
  const grid = blank()
  const stake = blank()
  for (const c of cells) {
    if (c.weekday >= 1 && c.weekday <= 7 && c.hour >= 0 && c.hour <= 23) {
      grid[c.weekday - 1][c.hour] += c.bets
      stake[c.weekday - 1][c.hour] += c.stake ?? 0
    }
  }
  return { grid, stake, max: Math.max(0, ...grid.flat()) }
}

const MOVES: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

/** Where an arrow key moves on the heatmap: rows 0..6 are the weekdays and row -1 the hours' all-days bars; columns
 *  0..23 are the hours and column 24 the weekday's total. The corner (-1, 24) holds nothing, so a move there stays put.
 *  With nothing picked yet it starts at `from`; null for any other key. */
export function heatMove(at: readonly [number, number] | null, key: string, from: readonly [number, number]): [number, number] | null {
  const m = MOVES[key]
  if (!m) return null
  if (!at) return [from[0], from[1]]
  const to: [number, number] = [Math.min(6, Math.max(-1, at[0] + m[0])), Math.min(24, Math.max(0, at[1] + m[1]))]
  return to[0] === -1 && to[1] === 24 ? [at[0], at[1]] : to
}

/** The funnel's nested counts as one whole split by each player's most recent bet: today, earlier this week, earlier
 *  this month, or not in 30 days. The windows nest (today ⊆ 7 days ⊆ 30 days ⊆ registered), so the parts add up to
 *  the players; a count that comes back out of order is clamped rather than drawn below zero. */
export function lastBetSplit(f: { registered: number; bettors30: number; bettors7: number; bettorsToday: number }) {
  const today = Math.max(0, f.bettorsToday)
  const week = Math.max(today, f.bettors7)
  const month = Math.max(week, f.bettors30)
  const all = Math.max(month, f.registered)
  return { today, week: week - today, month: month - week, idle: all - month, all }
}
