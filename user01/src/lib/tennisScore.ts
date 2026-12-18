/**
 * Live tennis score as the provider sends it (getScoreClean with "sport": "tennis"), read into one
 * predictable shape. Unlike the cricket reply there is no "data" wrapper: "players" holds both players
 * with their games per set, and "setInfo" the current set and the points of the game in play.
 * Anything missing becomes an empty string or list, so the view never has to guard a field.
 */

export interface TennisPlayer {
  name: string
  serving: boolean
  /** games won in each set, oldest first, e.g. ["6", "5"] */
  sets: string[]
  /** points in the game in play: "0", "15", "30", "40", "AD" */
  points: string
}

export interface TennisScore {
  /** e.g. "Set 1" */
  currentSet: string
  /** a heading for each set column, e.g. ["1", "2"]; as many as there are sets */
  setLabels: string[]
  /** the provider's name for the points column, e.g. "POINT" */
  pointLabel: string
  players: [TennisPlayer, TennisPlayer]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''

/** The provider's tennis reply as a TennisScore, or null when it is not one (needs two named players). */
export function parseTennisScore(raw: unknown): TennisScore | null {
  if (!isRecord(raw) || !Array.isArray(raw.players)) return null
  const info = isRecord(raw.setInfo) ? raw.setInfo : {}

  const players = raw.players.filter(isRecord).map((row, index) => ({
    name: text(row.name),
    serving: row.serving === true,
    sets: Array.isArray(row.sets) ? row.sets.map(text) : [],
    // setInfo carries the points as player1Points / player2Points
    points: text(info[`player${index + 1}Points`]),
  }))
  if (players.length !== 2 || !players.every((player) => player.name)) return null

  const labels = Array.isArray(info.setLabels) ? info.setLabels.map(text) : []
  const columns = Math.max(labels.length, players[0].sets.length, players[1].sets.length)

  return {
    currentSet: text(info.currentSet),
    setLabels: Array.from({ length: columns }, (_, index) => labels[index] || String(index + 1)),
    pointLabel: text(info.pointLabel),
    players: [players[0], players[1]],
  }
}

/** Who took a finished set (0 or 1), or null for the set in play, a level or an unreadable one. */
export function setWinner(score: TennisScore, index: number): 0 | 1 | null {
  if (index >= score.setLabels.length - 1) return null
  const [mine, theirs] = score.players.map((player) => Number(player.sets[index]))
  if (!Number.isFinite(mine) || !Number.isFinite(theirs) || mine === theirs) return null
  return mine > theirs ? 0 : 1
}

/** "Felix Auger-Aliassime" → "Auger-Aliassime", for the narrow halves of the court. */
export const surname = (name: string): string => name.trim().split(/\s+/).pop() ?? ''

/** Sets each player has taken so far (the set in play counts for nobody). */
export function setsWon(score: TennisScore): [number, number] {
  const won: [number, number] = [0, 0]
  score.setLabels.forEach((_, index) => {
    const winner = setWinner(score, index)
    if (winner !== null) won[winner] += 1
  })
  return won
}

/**
 * The game's moment, read from the points and who serves: "Deuce", "Break point" (the receiver is a point from the
 * game) or "Game point", plus a note on the server, "serving for the set at 5-4" when one more game takes it.
 * Null when the reply does not say who serves.
 */
export function tennisMoment(score: TennisScore): { label: string; note: string } | null {
  const server = score.players.findIndex((player) => player.serving)
  if (server < 0) return null
  const serving = score.players[server]
  const receiving = score.players[1 - server]
  const [mine, theirs] = [serving.points.toUpperCase(), receiving.points.toUpperCase()]
  let label = ''
  if (mine === '40' && theirs === '40') label = 'Deuce'
  else if (theirs === 'AD' || (theirs === '40' && mine !== 'AD')) label = 'Break point'
  else if (mine === 'AD' || (mine === '40' && theirs !== 'AD')) label = 'Game point'
  const live = score.setLabels.length - 1
  const [games, against] = [serving.sets[live] ?? '', receiving.sets[live] ?? '']
  const forSet = /^\d+$/.test(games) && /^\d+$/.test(against) && Number(games) >= 5 && Number(games) > Number(against)
  return { label, note: `${surname(serving.name)} serving${forSet ? ` for the set at ${games}-${against}` : ''}` }
}
