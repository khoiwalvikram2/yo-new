/**
 * Live football score as the provider sends it (getScoreClean with "sport": "football"). The reply is
 * small: the two teams, the score line, the match clock and, once the first half is over, the
 * half-time score. Anything missing becomes an empty string, so the view never has to guard a field.
 */

export interface FootballScore {
  team1: string
  team2: string
  /** the score as the provider writes it, e.g. "0-0" */
  score: string
  /** goals per team read from the score, or null when the score line can't be read */
  goals: [number, number] | null
  /** match clock, e.g. "3'" */
  time: string
  /** half-time score once the first half is over; empty before */
  halfTime: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''

/** "2-1" or "2 : 1" → [2, 1]; null for anything else. */
export function readGoals(score: string): [number, number] | null {
  const goals = /^(\d+)\s*[-:]\s*(\d+)$/.exec(score.trim())
  return goals ? [Number(goals[1]), Number(goals[2])] : null
}

/** The provider's football reply as a FootballScore, or null when it is not one (needs both teams). */
export function parseFootballScore(raw: unknown): FootballScore | null {
  if (!isRecord(raw) || !/^(football|soccer)$/i.test(text(raw.sport))) return null
  const match = isRecord(raw.data) && isRecord(raw.data.match) ? raw.data.match : {}
  const team1 = text(match.team1)
  const team2 = text(match.team2)
  if (!team1 || !team2) return null
  const score = text(match.score)
  return { team1, team2, score, goals: readGoals(score), time: text(match.time), halfTime: text(match.halfTime) }
}

/** The team (0 or 1) that scored between two score lines, or null when neither or both did. */
export function goalFor(before: string, after: string): 0 | 1 | null {
  const [was, now] = [readGoals(before), readGoals(after)]
  if (!was || !now) return null
  const scored = [now[0] > was[0], now[1] > was[1]]
  return scored[0] === scored[1] ? null : scored[0] ? 0 : 1
}

/** The match clock in minutes: "63'" → { minute: 63, added: 0 }, "45+2'" → { minute: 45, added: 2 }; null for "HT", "FT" or nothing. */
export function matchClock(time: string): { minute: number; added: number } | null {
  const clock = /^(\d{1,3})(?:\s*\+\s*(\d{1,2}))?\s*['’]?$/.exec(time.trim())
  return clock ? { minute: Number(clock[1]), added: Number(clock[2] ?? 0) } : null
}

/** Which part of the match it is, for the card's top line; empty when the reply does not say. */
export function matchHalf(score: FootballScore): string {
  const time = score.time.trim().toUpperCase()
  if (/^HT$|HALF/.test(time)) return 'Half time'
  if (/^FT$|FULL|END|FINISH/.test(time)) return 'Full time'
  const clock = matchClock(score.time)
  if (!clock) return ''
  if (clock.minute > 90) return 'Extra time'
  return score.halfTime || clock.minute > 45 ? '2nd half' : '1st half'
}
