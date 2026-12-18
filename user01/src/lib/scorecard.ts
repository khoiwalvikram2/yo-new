/**
 * Live cricket scorecard as the provider sends it (getScoreClean), read into one predictable shape.
 * Every value arrives as text ("346/10", "(92.3)", "57.14") and is shown as text; anything missing
 * becomes an empty string or list, so the view never has to guard a field.
 *
 * The provider answers in two shapes. The full one has rates, overs, bowlers and per-field batting
 * figures; the shorter one (seen for a women's T20) has a run rate per innings, "recentBalls" instead
 * of overs, and each batter as "score": "38 (33)". Both are read into the same Scorecard.
 */

export interface ScorecardInnings {
  team: string
  /** 1 or 2 (a Test has two per team); null when the provider gives none */
  innings: number | null
  /** runs/wickets, e.g. "346/10" */
  score: string
  /** overs bowled, without the provider's brackets, e.g. "92.3" */
  overs: string
  /** this innings' run rate, given per innings in the shorter reply */
  crr: string
}

export interface ScorecardBatsman {
  /** without the provider's "*" strike marker */
  name: string
  /** the provider marks the batter on strike with a "*" on the name */
  onStrike: boolean
  runs: string
  balls: string
  fours: string
  sixes: string
  strikeRate: string
}

export interface ScorecardBowler {
  name: string
  overs: string
  maidens: string
  runs: string
  wickets: string
  economy: string
}

export interface ScorecardOver {
  /** e.g. "Over 131" */
  label: string
  balls: string[]
}

export interface Scorecard {
  team1: string
  team2: string
  /** what happened on the last ball, e.g. "NO RUN" */
  commentary: string
  /** state of the chase, e.g. "AFG need 168 runs to win" */
  targetText: string
  partnership: string
  lastWicket: string
  /** current / required run rate */
  crr: string
  rrr: string
  innings: ScorecardInnings[]
  /** recent overs, newest first */
  overs: ScorecardOver[]
  /** the shorter reply's latest balls, oldest first, in place of overs */
  recentBalls: string[]
  batsmen: ScorecardBatsman[]
  bowlers: ScorecardBowler[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''

const records = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : [])

const balls = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : [])

/** Runs per 100 balls, written like the provider's ("115.15", "140"); empty when it can't be worked out. */
const strikeRate = (runs: string, faced: string): string => {
  const rate = (Number(runs) / Number(faced)) * 100
  return runs && Number(faced) > 0 && Number.isFinite(rate) ? String(Number(rate.toFixed(2))) : ''
}

/**
 * The provider's reply as a Scorecard, or null when it carries nothing to show
 * (not the expected shape, or no teams, innings or batsmen in it).
 */
export function parseScorecard(raw: unknown): Scorecard | null {
  if (!isRecord(raw) || !isRecord(raw.data)) return null
  // the same endpoint answers tennis and football too, and football also has data.match.team1/team2
  if (raw.sport !== undefined && text(raw.sport).toLowerCase() !== 'cricket') return null
  const data = raw.data
  const match = isRecord(data.match) ? data.match : {}
  const rates = isRecord(data.rates) ? data.rates : {}

  const innings = records(data.innings)
    .map((row) => {
      const number = Number(row.innings)
      return {
        team: text(row.team),
        innings: Number.isInteger(number) && number > 0 ? number : null,
        score: text(row.score),
        overs: text(row.overs).replace(/^\(|\)$/g, '').trim(),
        crr: text(row.crr),
      }
    })
    .filter((row) => row.team && row.score)

  const batsmen = records(data.batsmen)
    .map((row) => {
      // the shorter reply has only "score": "38 (33)"
      const [, scoreRuns = '', scoreBalls = ''] = /^(\d+)\*?\s*(?:\((\d+)\))?/.exec(text(row.score)) ?? []
      const runs = text(row.runs) || scoreRuns
      const faced = text(row.balls) || scoreBalls
      return {
        name: text(row.name).replace(/^\*+|\*+$/g, '').trim(),
        onStrike: /^\*|\*$/.test(text(row.name)),
        runs,
        balls: faced,
        fours: text(row.fours),
        sixes: text(row.sixes),
        strikeRate: text(row.strikeRate) || strikeRate(runs, faced),
      }
    })
    .filter((row) => row.name)

  const bowlers = records(data.bowlers)
    .map((row) => ({
      name: text(row.name),
      overs: text(row.overs),
      maidens: text(row.maidens),
      runs: text(row.runs),
      wickets: text(row.wickets),
      economy: text(row.economy),
    }))
    .filter((row) => row.name)

  const overs = records(data.overs)
    .map((row) => ({
      label: text(row.over),
      balls: balls(row.balls),
    }))
    .filter((row) => row.label || row.balls.length > 0)

  const team1 = text(match.team1)
  const team2 = text(match.team2)
  if (!team1 && !team2 && innings.length === 0 && batsmen.length === 0) return null

  return {
    team1,
    team2,
    commentary: text(match.commentary),
    targetText: text(match.targetText),
    partnership: text(match.partnership),
    lastWicket: text(match.lastWicket),
    crr: text(rates.crr),
    rrr: text(rates.rrr),
    innings,
    overs,
    recentBalls: balls(data.recentBalls),
    batsmen,
    bowlers,
  }
}

/**
 * Innings grouped per team, team1 first: a Test shows "346/10 & 372/7" on one row per side.
 * A team named in the match but without an innings yet still gets its (empty) row.
 */
export function inningsByTeam(score: Scorecard): Array<{ team: string; innings: ScorecardInnings[] }> {
  const rows = new Map<string, ScorecardInnings[]>()
  for (const team of [score.team1, score.team2]) if (team) rows.set(team, [])
  for (const entry of score.innings) rows.set(entry.team, [...(rows.get(entry.team) ?? []), entry])
  return [...rows].map(([team, innings]) => ({
    team,
    innings: [...innings].sort((a, b) => (a.innings ?? 0) - (b.innings ?? 0)),
  }))
}

/**
 * The innings being played right now, or null when the reply does not settle it. The provider has no
 * field for it, so hints are read in turn: the chase line names the batting side ("SL need 62 runs off
 * 50 balls"), the newest over follows from the batting innings' overs ("11.4" is in Over 12), and in a
 * first innings the other side is still at "0/0 (0.0)".
 */
export function battingInnings(score: Scorecard): ScorecardInnings | null {
  const chasing = /^(.+?)\s+needs?\b/i.exec(score.targetText)?.[1]?.trim().toLowerCase()
  if (chasing) {
    const theirs = score.innings.filter((entry) => entry.team.toLowerCase() === chasing)
    if (theirs.length > 0) return theirs.reduce((last, entry) => ((entry.innings ?? 0) >= (last.innings ?? 0) ? entry : last))
  }

  const over = Number(/\d+/.exec(score.overs[0]?.label ?? '')?.[0])
  if (Number.isInteger(over) && over > 0) {
    const inThatOver = score.innings.filter((entry) => {
      const bowled = Number(entry.overs)
      if (!Number.isFinite(bowled)) return false
      // "11.4" is in over 12; "12.0" has just finished over 12
      return Math.floor(bowled) === over - 1 || bowled === over
    })
    if (inThatOver.length === 1) return inThatOver[0]
  }

  // only one side has faced a ball yet: "101/3 (13.2)" against "0/0 (0.0)"
  const started = score.innings.filter(inningsStarted)
  if (started.length === 1) return started[0]

  return score.innings.length === 1 ? score.innings[0] : null
}

/** False for an innings the provider lists before a ball of it is bowled ("0/0", "0.0"). */
export function inningsStarted(entry: ScorecardInnings): boolean {
  return Number(entry.overs) > 0 || (runsOf(entry.score) ?? 0) > 0
}

/** Runs in an innings score: "107/2" → 107. */
const runsOf = (score: string): number | null => {
  const runs = /^\d+/.exec(score.trim())?.[0]
  return runs === undefined ? null : Number(runs)
}

/** The target being chased: runs still needed plus the batting side's runs (62 + 107 = 169); null outside a chase. */
export function chaseTarget(score: Scorecard, batting: ScorecardInnings | null): number | null {
  const needed = /\bneeds?\s+(\d+)/i.exec(score.targetText)?.[1]
  const runs = batting ? runsOf(batting.score) : null
  return needed === undefined || runs === null ? null : Number(needed) + runs
}

/**
 * The chase line short enough for a narrow card: "SL need 62 runs off 50 balls" → "SL need 62 off 50".
 * Any other line ("PAK won by 5 runs") is returned as it is.
 */
export function shortChase(text: string): string {
  if (!/\bneeds?\s+\d+/i.test(text)) return text
  return text.replace(/\s+runs?\b/i, '').replace(/(\d+)\s+balls?\b/i, '$1').replace(/\s{2,}/g, ' ').trim()
}

/**
 * The balls for the strip under the ground. The full reply has its overs. The shorter reply's
 * "recentBalls" are this over's when their legal balls match the batting side's overs ("13.5" is 5
 * balls into Over 14); otherwise they are only the latest balls, and current is false so no empty
 * slots are drawn after them.
 */
export function overInPlay(score: Scorecard, batting: ScorecardInnings | null): (ScorecardOver & { current: boolean }) | null {
  if (score.overs[0]) return { ...score.overs[0], current: true }
  if (score.recentBalls.length === 0) return null
  const [, whole, part = '0'] = /^(\d+)(?:\.(\d))?$/.exec(batting?.overs ?? '') ?? []
  const into = Number(part)
  if (whole !== undefined && (into > 0 || Number(whole) > 0) && legalBalls(score.recentBalls) === (into || 6)) {
    return { label: `Over ${Number(whole) + (into > 0 ? 1 : 0)}`, balls: score.recentBalls, current: true }
  }
  return { label: 'Recent', balls: score.recentBalls, current: false }
}

/** "Over 12" → "Ov 12" */
export const shortOverLabel = (label: string): string => label.replace(/^over\s*/i, 'Ov ').trim()

/** Legal deliveries in an over so far: a wide or a no-ball is bowled again. */
export function legalBalls(balls: string[]): number {
  return balls.filter((ball) => !/WD|WIDE|NB|NO ?BALL/i.test(ball)).length
}

/** Runs off an over when every ball is plain runs, a dot or a wicket; null when extras make the sum unsure. */
export function overRuns(balls: string[]): number | null {
  let total = 0
  for (const ball of balls) {
    const value = ball.trim().toUpperCase()
    if (/^\d+$/.test(value)) total += Number(value)
    else if (value !== '.' && value !== 'W' && value !== 'OUT') return null
  }
  return total
}

export type BallKind = 'wicket' | 'six' | 'four' | 'extra' | 'dot' | 'run'

/** The provider's last-ball line ("FOUR", "WICKET", "NO RUN", "BALL CHALU") as a kind, for its colour. */
export function commentaryKind(commentary: string): BallKind {
  const value = commentary.trim().toUpperCase()
  if (/NOT OUT/.test(value)) return 'run'
  if (/WICKET|\bOUT\b|BOWLED|CAUGHT|LBW|STUMP/.test(value)) return 'wicket'
  if (/SIX|^6\b/.test(value)) return 'six'
  if (/FOUR|^4\b|BOUNDARY/.test(value)) return 'four'
  if (/WIDE|NO ?BALL/.test(value)) return 'extra'
  return 'run'
}

/** What a ball in the over strip was, for its colour: "W", "6", "4", "wd"/"nb"/"lb", "0", or plain runs. */
export function ballKind(ball: string): BallKind {
  const value = ball.trim().toUpperCase()
  if (/WD|WIDE|NB|NO ?BALL|LB|BYE/.test(value) || /^\d*B$/.test(value)) return 'extra'
  if (value.includes('W') || value === 'OUT') return 'wicket'
  if (value.startsWith('6')) return 'six'
  if (value.startsWith('4')) return 'four'
  if (value === '' || value === '0' || value === '.') return 'dot'
  return 'run'
}

/** The chase line's runs and balls: "SL need 62 runs off 50 balls" → { runs: 62, balls: 50 }; balls null when the line gives none. */
export function chaseNeed(text: string): { runs: number; balls: number | null } | null {
  const runs = /\bneeds?\s+(\d+)/i.exec(text)?.[1]
  if (runs === undefined) return null
  const balls = /\b(?:off|in|from)\s+(\d+)\s+balls?\b/i.exec(text)?.[1]
  return { runs: Number(runs), balls: balls === undefined ? null : Number(balls) }
}

/** Wickets in hand from an innings score: "107/2" → 8; null when the score has no wickets part. */
export function wicketsLeft(score: string): number | null {
  const fallen = /^\s*\d+\s*\/\s*(\d+)/.exec(score)?.[1]
  return fallen === undefined ? null : Math.max(0, 10 - Number(fallen))
}

/** Runs in an innings score, for the chase ring: "107/2" → 107. */
export const inningsRuns = (score: string): number | null => runsOf(score)
