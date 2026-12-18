import { parseScorecard, type Scorecard } from './scorecard'
import { parseTennisScore, type TennisScore } from './tennisScore'
import { parseFootballScore, type FootballScore } from './footballScore'

/** The provider's live score reply (sportsScorecard) read as the sport it is for. */
export type LiveScore =
  | { sport: 'cricket'; cricket: Scorecard }
  | { sport: 'tennis'; tennis: TennisScore }
  | { sport: 'football'; football: FootballScore }

/** Tennis and football replies have their own shapes; anything else is tried as a cricket scorecard. */
export function parseLiveScore(raw: unknown): LiveScore | null {
  const tennis = parseTennisScore(raw)
  if (tennis) return { sport: 'tennis', tennis }
  const football = parseFootballScore(raw)
  if (football) return { sport: 'football', football }
  const cricket = parseScorecard(raw)
  return cricket ? { sport: 'cricket', cricket } : null
}

/**
 * A short code for a team's crest or score bar. The provider's short names stay as they are ("PAK", "SL"); a name of
 * three words or more gives its initials ("Chennai Super Kings" → "CSK"); anything else its first three letters
 * ("Yokohama FC" → "YOK", "Urawa" → "URA").
 */
export function teamCode(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 1 && words[0].length <= 4) return words[0].toUpperCase()
  if (words.length >= 3) return words.map((word) => word[0]).join('').slice(0, 4).toUpperCase()
  return (words[0] ?? '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3).toUpperCase()
}
