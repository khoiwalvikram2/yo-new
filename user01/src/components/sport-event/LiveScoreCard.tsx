import { useEffect, useState } from 'react'
import { getSportsScorecard } from '@/lib/api/scorecard'
import { parseLiveScore, type LiveScore } from '@/lib/liveScore'
import {
  ballKind,
  battingInnings,
  chaseTarget,
  commentaryKind,
  inningsByTeam,
  inningsStarted,
  legalBalls,
  overInPlay,
  overRuns,
  shortChase,
  type Scorecard,
} from '@/lib/scorecard'
import { setWinner, type TennisScore } from '@/lib/tennisScore'
import type { FootballScore } from '@/lib/footballScore'
import './live-score.css'

/** The server keeps the provider's reply for 3 seconds, so asking more often gains nothing. */
const LIVE_POLL_MS = 3_000
/** No score yet (not started, finished, no coverage): look again, but rarely. */
const IDLE_POLL_MS = 15_000

/**
 * Live cricket, tennis or football score (owner 2026-12-17, asiasport247) from the server's scorecard proxy. user01's
 * own look, not gw's: stacked team rows with the score on the right, run-rate cells, this over as tiles, then the
 * batters and bowler as a list.
 */
export default function LiveScoreCard({ eventCode }: { eventCode: string }) {
  // Kept with the event it belongs to, so switching event never shows the old score.
  const [loaded, setLoaded] = useState<{ eventCode: string; score: LiveScore | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    let first = true
    let timer: ReturnType<typeof setTimeout> | undefined

    const poll = async () => {
      let wait = LIVE_POLL_MS
      // A hidden tab keeps the score it has; the first look is always made.
      if (first || !document.hidden) {
        first = false
        try {
          const score = parseLiveScore(await getSportsScorecard(eventCode))
          if (score === null) wait = IDLE_POLL_MS
          if (!cancelled) setLoaded({ eventCode, score })
        } catch {
          wait = IDLE_POLL_MS
          // A failed poll keeps the score on screen; a first failure reads as "no score".
          if (!cancelled) setLoaded(prev => (prev?.eventCode === eventCode ? prev : { eventCode, score: null }))
        }
      }
      if (!cancelled) timer = setTimeout(poll, wait)
    }

    void poll()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [eventCode])

  const current = loaded?.eventCode === eventCode ? loaded : null
  if (!current) {
    return (
      <section className="ls-card" aria-label="Live score" aria-busy="true">
        <span className="ls-skeleton" />
        <span className="ls-skeleton" />
      </section>
    )
  }
  if (!current.score) {
    return (
      <section className="ls-card" aria-label="Live score">
        <p className="ls-empty">No live score for this match yet</p>
      </section>
    )
  }
  const live = current.score
  if (live.sport === 'tennis') return <TennisScoreCard key={eventCode} score={live.tennis} />
  if (live.sport === 'football') return <FootballScoreCard key={eventCode} score={live.football} />
  return <CricketScoreCard key={eventCode} score={live.cricket} />
}

function LiveMark() {
  return <span className="ls-live">Live</span>
}

function CricketScoreCard({ score }: { score: Scorecard }) {
  const batting = battingInnings(score)
  const target = chaseTarget(score, batting)
  const over = overInPlay(score, batting)
  // The shorter reply gives the run rate per innings.
  const stats = [
    ['CRR', batting?.crr || score.crr],
    ['RRR', score.rrr],
    ['Target', target === null ? '' : String(target)],
  ].filter(([, value]) => value)
  const toCome = over?.current ? Math.max(0, 6 - legalBalls(over.balls)) : 0
  const runs = over ? overRuns(over.balls) : null

  return (
    <section className="ls-card" aria-label="Live score">
      <header className="ls-head">
        <LiveMark />
        {score.commentary && <span className="ls-last" data-kind={commentaryKind(score.commentary)}>{score.commentary}</span>}
      </header>

      <div className="ls-teams">
        {inningsByTeam(score).map(({ team, innings }) => {
          // The provider lists the side waiting to bat as "0/0 (0.0)".
          const played = innings.filter(inningsStarted)
          const latest = played[played.length - 1]
          return (
            <div key={team} className="ls-team" data-batting={String(Boolean(batting) && batting?.team === team)}>
              <span className="ls-team-name">{team}</span>
              {latest ? (
                <>
                  <span className="ls-team-overs">{latest.overs ? `${latest.overs} ov` : ''}</span>
                  <span className="ls-team-score">{played.map(entry => entry.score).join(' & ')}</span>
                </>
              ) : (
                <span className="ls-team-wait">Yet to bat</span>
              )}
            </div>
          )
        })}
      </div>

      {score.targetText && <p className="ls-status">{shortChase(score.targetText)}</p>}

      {stats.length > 0 && (
        <dl className="ls-stats">
          {stats.map(([label, value]) => (
            <div key={label} className="ls-stat">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {over && (
        <div className="ls-over">
          <span className="ls-over-label">{over.label}</span>
          <ol className="ls-balls">
            {over.balls.map((ball, index) => (
              <li key={index} className="ls-ball" data-kind={ballKind(ball)}>{ball}</li>
            ))}
            {Array.from({ length: toCome }, (_, index) => (
              <li key={`next-${index}`} className="ls-ball" data-kind="next" aria-hidden="true" />
            ))}
          </ol>
          {runs !== null && <span className="ls-over-runs">{runs} {runs === 1 ? 'run' : 'runs'}</span>}
        </div>
      )}

      {score.batsmen.length > 0 && (
        <div className="ls-list" role="table" aria-label="Batting">
          <div className="ls-list-head" role="row"><span>Batting</span><span>R (B)</span><span>4s/6s</span><span>SR</span></div>
          {score.batsmen.map(batter => (
            <div key={batter.name} className="ls-player" role="row" data-strike={String(batter.onStrike)}>
              <span className="ls-player-name">{batter.name}</span>
              <span className="ls-player-main">{batter.runs || '0'}{batter.balls ? ` (${batter.balls})` : ''}</span>
              <span className="ls-player-sub">{batter.fours || batter.sixes ? `${batter.fours || '0'}/${batter.sixes || '0'}` : '–'}</span>
              <span className="ls-player-sub">{batter.strikeRate || '–'}</span>
            </div>
          ))}
        </div>
      )}

      {score.bowlers.length > 0 && (
        <div className="ls-list" role="table" aria-label="Bowling">
          <div className="ls-list-head" role="row"><span>Bowling</span><span>W-R</span><span>O</span><span>Econ</span></div>
          {score.bowlers.map(bowler => (
            <div key={bowler.name} className="ls-player" role="row" data-strike="false">
              <span className="ls-player-name">{bowler.name}</span>
              <span className="ls-player-main">{`${bowler.wickets || '0'}-${bowler.runs || '0'}`}</span>
              <span className="ls-player-sub">{bowler.overs || '–'}</span>
              <span className="ls-player-sub">{bowler.economy || '–'}</span>
            </div>
          ))}
        </div>
      )}

      {(score.partnership || score.lastWicket) && (
        <dl className="ls-notes">
          {score.partnership && <div><dt>Partnership</dt><dd>{score.partnership}</dd></div>}
          {score.lastWicket && <div><dt>Last wicket</dt><dd>{score.lastWicket}</dd></div>}
        </dl>
      )}
    </section>
  )
}

function TennisScoreCard({ score }: { score: TennisScore }) {
  return (
    <section className="ls-card" aria-label="Live score">
      <header className="ls-head">
        <LiveMark />
        {score.currentSet && <span className="ls-head-meta">{score.currentSet}</span>}
      </header>
      <div className="ls-tennis-head" aria-hidden="true">
        <span />
        <span className="ls-sets">{score.setLabels.map(label => <span key={label} className="ls-set-label">{label}</span>)}</span>
        <span className="ls-set-label">{score.pointLabel ? 'Pts' : ''}</span>
      </div>
      <div className="ls-teams">
        {score.players.map((player, index) => (
          <div key={index} className="ls-team is-tennis" data-serving={String(player.serving)}>
            <span className="ls-serve" aria-label={player.serving ? 'Serving' : undefined} />
            <span className="ls-team-name">{player.name}</span>
            <span className="ls-sets">
              {score.setLabels.map((label, set) => (
                <span key={label} className="ls-set" data-won={String(setWinner(score, set) === index)}>{player.sets[set] ?? ''}</span>
              ))}
            </span>
            <span className="ls-points">{player.points || '0'}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

function FootballScoreCard({ score }: { score: FootballScore }) {
  return (
    <section className="ls-card" aria-label="Live score">
      <header className="ls-head">
        <LiveMark />
        {score.time && <span className="ls-clock">{score.time}</span>}
      </header>
      <div className="ls-teams">
        {[score.team1, score.team2].map((team, index) => (
          <div key={team} className="ls-team is-football">
            <span className="ls-team-name">{team}</span>
            <span className="ls-goals">{score.goals ? score.goals[index] : ''}</span>
          </div>
        ))}
      </div>
      {!score.goals && score.score && <p className="ls-status">{score.score}</p>}
      {score.halfTime && (
        <dl className="ls-notes">
          <div><dt>HT</dt><dd>{score.halfTime}</dd></div>
        </dl>
      )}
    </section>
  )
}
