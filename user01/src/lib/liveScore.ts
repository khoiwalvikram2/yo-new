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
