import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { getSportsScorecard } from '@/lib/api/scorecard'
import { parseLiveScore, teamCode, type LiveScore } from '@/lib/liveScore'
import {
  ballKind,
  battingInnings,
  chaseNeed,
  chaseTarget,
  inningsByTeam,
  inningsRuns,
  inningsStarted,
  legalBalls,
  overInPlay,
  overRuns,
  shortOverLabel,
  wicketsLeft,
  type Scorecard,
  type ScorecardBatsman,
  type ScorecardBowler,
} from '@/lib/scorecard'
import { setWinner, setsWon, surname, tennisMoment, type TennisScore } from '@/lib/tennisScore'
import { goalFor, matchClock, matchHalf, type FootballScore } from '@/lib/footballScore'
import './live-score.css'

/** The server keeps the provider's reply for 3 seconds, so asking more often gains nothing. */
const LIVE_POLL_MS = 3_000
/** No score yet (not started, finished, no coverage): look again, but rarely. */
const IDLE_POLL_MS = 15_000
/** How long a goal seen while watching keeps its mark on the side that scored. */
const GOAL_MARK_MS = 90_000

/**
 * Live cricket, tennis or football score (owner 2026-12-17, asiasport247) from the server's scorecard proxy. user01's
 * own look, not gw's: owner 2026-12-18 picked canvas design C ("Turf ring"), each sport drawn on its own ground. Cricket
 * sits on a stadium (the chase on a ring, this over on a pitch strip, chips, then Batting / Bowling / Info tabs),
 * football on a pitch (the score in the centre circle, a match clock), tennis on a court (sets, a point tile and the
 * game's moment). Only what the provider sends is shown.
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

/** An id React gives, made safe for SVG url(#…) references (no colons). */
function useSvgId(): string {
  return `ls${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
}

// ------------------------------------------------------------------------------------------------ cricket

type CricketTab = 'bat' | 'bowl' | 'info'
const TAB_NAMES: Record<CricketTab, string> = { bat: 'Batting', bowl: 'Bowling', info: 'Info' }

function CricketScoreCard({ score }: { score: Scorecard }) {
  const id = useSvgId()
  const [picked, setPicked] = useState<CricketTab>('bat')

  const batting = battingInnings(score)
  const target = chaseTarget(score, batting)
  const need = chaseNeed(score.targetText)
  const runs = batting ? inningsRuns(batting.score) : null
  const wickets = batting ? wicketsLeft(batting.score) : null
  const crr = batting?.crr || score.crr
  const chasing = target !== null && need !== null && runs !== null
  const over = overInPlay(score, batting)

  // The side batting now first, then the other.
  const sides = inningsByTeam(score)
    .map(({ team, innings }) => {
      // The provider lists the side waiting to bat as "0/0 (0.0)".
      const played = innings.filter(inningsStarted)
      return { team, played, batting: Boolean(batting) && batting?.team === team }
    })
    .sort((a, b) => Number(b.batting) - Number(a.batting))

  const chips: Array<{ label: string; value: string; accent: boolean }> = []
  if (wickets !== null) chips.push({ label: 'Wkts left', value: String(wickets), accent: false })
  if (crr) chips.push({ label: 'CRR', value: crr, accent: false })
  if (chasing && score.rrr) chips.push({ label: 'RRR', value: score.rrr, accent: true })
  else if (!chasing && score.partnership) chips.push({ label: "P'ship", value: score.partnership, accent: false })

  const rate = Number(crr)
  const ring = chasing
    ? {
        value: Math.min(1, Math.max(0, runs / target)),
        top: String(need.runs),
        bottom: need.balls === null ? 'TO WIN' : `OFF ${need.balls}`,
        label: `Chase: ${runs} of ${target} runs, ${need.runs} needed${need.balls === null ? '' : ` from ${need.balls} balls`}`,
      }
    : crr && Number.isFinite(rate)
      ? { value: Math.min(1, Math.max(0, rate / 12)), top: crr, bottom: 'RUN RATE', label: `Run rate ${crr}` }
      : null

  const previous = score.overs[1]
  const previousRuns = previous ? overRuns(previous.balls) : null
  const info = [
    ['Partnership', score.partnership],
    ['Last wicket', score.lastWicket],
    ['Last ball', score.commentary],
    ['Previous over', previous ? `${shortOverLabel(previous.label)} · ${previousRuns === null ? previous.balls.join(' ') : `${previousRuns} ${previousRuns === 1 ? 'run' : 'runs'}`}` : ''],
  ].filter(([, value]) => value)

  const batters = score.batsmen.slice(0, 2)
  const bowlers = score.bowlers.slice(0, 2)
  const tabs = (['bat', 'bowl', 'info'] as const).filter(tab =>
    tab === 'bat' ? batters.length > 0 : tab === 'bowl' ? bowlers.length > 0 : info.length > 0)
  const active = tabs.includes(picked) ? picked : tabs[0]

  const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    const next = tabs[(tabs.indexOf(active) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
    setPicked(next)
    document.getElementById(`${id}-${next}`)?.focus()
  }

  const toCome = over?.current ? Math.max(0, 6 - legalBalls(over.balls)) : 0
  const overLabel = over ? shortOverLabel(over.label) : ''

  return (
    <section className="ls-card ls-sport ls-c" data-sport="cricket" aria-label="Live score">
      <StadiumArt id={id} />
      <div className="ls-c-body">
        <div className="ls-c-top">
          <div className="ls-sides">
            <p className="ls-meta">
              <LiveMark />
              {target !== null && <span className="ls-meta-note">· Target {target}</span>}
            </p>
            {sides.map(side => {
              const latest = side.played[side.played.length - 1]
              const earlier = side.played.slice(0, -1).map(entry => entry.score.replace('/', '-'))
              return (
                <div key={side.team} className="ls-side" data-batting={String(side.batting)}>
                  <span className="ls-side-mark">{side.batting && <span className="sr-only">Batting:</span>}</span>
                  <span className="ls-side-code" title={side.team}>{teamCode(side.team)}</span>
                  {latest ? (
                    <>
                      {earlier.length > 0 && <span className="ls-side-prev">{earlier.join(' & ')} &amp;</span>}
                      <span className="ls-side-score">{latest.score.replace('/', '-')}</span>
                      <span className="ls-side-overs">{latest.overs ? `${latest.overs.replace(/\.0$/, '')} ov` : ''}</span>
                    </>
                  ) : (
                    <span className="ls-side-wait">Yet to bat</span>
                  )}
                </div>
              )
            })}
          </div>
          {ring && <ScoreRing {...ring} />}
        </div>

        {over && (
          <div className="ls-pitch">
            <span className="ls-pitch-label">{overLabel}</span>
            <div className="ls-balls" role="img" aria-label={`${overLabel}: ${over.balls.join(', ')}`}>
              {over.balls.map((ball, index) => {
                const kind = ballKind(ball)
                return <span key={index} className="ls-ball" data-kind={kind}>{kind === 'dot' ? '•' : ball}</span>
              })}
              {Array.from({ length: toCome }, (_, index) => (
                <span key={`next-${index}`} className="ls-ball" data-kind="next" />
              ))}
            </div>
          </div>
        )}

        {chips.length > 0 && (
          <dl className="ls-chips">
            {chips.map(chip => (
              <div key={chip.label} className="ls-chip" data-accent={String(chip.accent)}>
                <dt>{chip.label}</dt>
                <dd>{chip.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {active && (
          <>
            <div className="ls-tabs" role="tablist" aria-label="Score details" onKeyDown={moveTab}>
              {tabs.map(tab => (
                <button
                  key={tab}
                  id={`${id}-${tab}`}
                  type="button"
                  role="tab"
                  className="ls-tab"
                  aria-selected={tab === active}
                  aria-controls={`${id}-panel`}
                  tabIndex={tab === active ? 0 : -1}
                  onClick={() => setPicked(tab)}
                >
                  {TAB_NAMES[tab]}
                </button>
              ))}
            </div>
            <div className="ls-panel" data-tabs={tabs.length} role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${active}`}>
              {active === 'bat' && batters.map(batter => <BatterCard key={batter.name} batter={batter} />)}
              {active === 'bowl' && bowlers.map((bowler, index) => <BowlerCard key={bowler.name} bowler={bowler} current={index === 0} />)}
              {active === 'info' && (
                <dl className="ls-infos">
                  {info.map(([label, value]) => (
                    <div key={label} className="ls-info">
                      <dt>{label}</dt>
                      <dd title={value}>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function BatterCard({ batter }: { batter: ScorecardBatsman }) {
  return (
    <div className="ls-p" data-active={String(batter.onStrike)}>
      <span className="ls-p-head">
        <span className="ls-p-name">{batter.name}</span>
        <span className="ls-p-tag">{batter.onStrike ? 'On strike' : ''}</span>
      </span>
      <span className="ls-p-main"><b>{batter.runs || '0'}</b>{batter.balls ? <small> ({batter.balls})</small> : null}</span>
      <span className="ls-p-sub">{`4s ${batter.fours || '0'} · 6s ${batter.sixes || '0'} · SR ${batter.strikeRate || '–'}`}</span>
    </div>
  )
}

function BowlerCard({ bowler, current }: { bowler: ScorecardBowler; current: boolean }) {
  return (
    <div className="ls-p" data-active={String(current)}>
      <span className="ls-p-head">
        <span className="ls-p-name">{bowler.name}</span>
        <span className="ls-p-tag">{current ? 'Bowling' : ''}</span>
      </span>
      <span className="ls-p-main"><b>{`${bowler.wickets || '0'}-${bowler.runs || '0'}`}</b>{bowler.overs ? <small> ({bowler.overs} ov)</small> : null}</span>
      <span className="ls-p-sub">{`Maidens ${bowler.maidens || '0'} · Econ ${bowler.economy || '–'}`}</span>
    </div>
  )
}

const RING_R = 36
const RING_C = 2 * Math.PI * RING_R

function ScoreRing({ value, top, bottom, label }: { value: number; top: string; bottom: string; label: string }) {
  return (
    <svg className="ls-ring" viewBox="0 0 84 84" role="img" aria-label={label}>
      <circle className="ls-ring-track" cx="42" cy="42" r={RING_R} />
      <circle className="ls-ring-fill" cx="42" cy="42" r={RING_R} strokeDasharray={`${(RING_C * value).toFixed(1)} ${RING_C.toFixed(1)}`} transform="rotate(-90 42 42)" />
      <text className="ls-ring-top" x="42" y="44" textAnchor="middle">{top}</text>
      <text className="ls-ring-bottom" x="42" y="59" textAnchor="middle">{bottom}</text>
    </svg>
  )
}

/** The cricket ground behind the card: crowd in the stands, the oval rope, the 30-yard circle, the pitch, floodlights. */
function StadiumArt({ id }: { id: string }) {
  return (
    <svg className="ls-art" viewBox="0 0 390 308" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`${id}-crowd`} width="7" height="6" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.1" fill="#FFFFFF" fillOpacity=".16" />
          <circle cx="5.5" cy="5" r="1.1" fill="#F6D9A6" fillOpacity=".12" />
        </pattern>
        <radialGradient id={`${id}-field`} cx=".5" cy=".5" r=".6">
          <stop offset="0" stopColor="#1D6345" />
          <stop offset=".7" stopColor="#144D35" />
          <stop offset="1" stopColor="#0F3D2A" />
        </radialGradient>
        <pattern id={`${id}-mow`} width="44" height="10" patternUnits="userSpaceOnUse">
          <rect width="22" height="10" fill="#FFFFFF" fillOpacity=".04" />
        </pattern>
        <clipPath id={`${id}-oval`}><ellipse cx="195" cy="214" rx="262" ry="190" /></clipPath>
        <radialGradient id={`${id}-lamp`} cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#FFF4CC" stopOpacity=".85" />
          <stop offset="1" stopColor="#FFF4CC" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-beam`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFF1C2" stopOpacity=".18" />
          <stop offset=".7" stopColor="#FFF1C2" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-shade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".45" stopColor="#04140E" stopOpacity="0" />
          <stop offset="1" stopColor="#04140E" stopOpacity=".72" />
        </linearGradient>
      </defs>
      <rect width="390" height="308" fill="#0B1B15" />
      <rect width="390" height="308" fill={`url(#${id}-crowd)`} />
      <ellipse cx="195" cy="214" rx="300" ry="222" fill="none" stroke="#000000" strokeOpacity=".35" strokeWidth="8" />
      <ellipse cx="195" cy="214" rx="280" ry="206" fill="none" stroke="#000000" strokeOpacity=".45" strokeWidth="6" />
      <ellipse cx="195" cy="214" rx="262" ry="190" fill={`url(#${id}-field)`} />
      <rect width="390" height="308" fill={`url(#${id}-mow)`} clipPath={`url(#${id}-oval)`} />
      <ellipse cx="195" cy="214" rx="255" ry="183" fill="none" stroke="#FFFFFF" strokeOpacity=".32" strokeWidth="2" />
      <ellipse cx="195" cy="214" rx="150" ry="112" fill="none" stroke="#FFFFFF" strokeOpacity=".13" strokeWidth="1.5" strokeDasharray="5 6" />
      <rect x="183" y="166" width="24" height="96" fill="#C9AE78" fillOpacity=".22" />
      <line x1="178" y1="176" x2="212" y2="176" stroke="#FFFFFF" strokeOpacity=".28" strokeWidth="1.5" />
      <line x1="178" y1="252" x2="212" y2="252" stroke="#FFFFFF" strokeOpacity=".28" strokeWidth="1.5" />
      <polygon points="16,4 36,4 170,240 0,240" fill={`url(#${id}-beam)`} />
      <polygon points="354,4 374,4 390,240 220,240" fill={`url(#${id}-beam)`} />
      <circle cx="26" cy="6" r="30" fill={`url(#${id}-lamp)`} fillOpacity=".55" />
      <circle cx="364" cy="6" r="30" fill={`url(#${id}-lamp)`} fillOpacity=".55" />
      <rect x="14" y="0" width="24" height="9" fill="#1B2A24" />
      <rect x="352" y="0" width="24" height="9" fill="#1B2A24" />
      <g fill="#FFF6D8">
        <circle cx="19" cy="4.5" r="1.8" /><circle cx="26" cy="4.5" r="1.8" /><circle cx="33" cy="4.5" r="1.8" />
        <circle cx="357" cy="4.5" r="1.8" /><circle cx="364" cy="4.5" r="1.8" /><circle cx="371" cy="4.5" r="1.8" />
      </g>
      <rect width="390" height="308" fill={`url(#${id}-shade)`} />
    </svg>
  )
}

// ------------------------------------------------------------------------------------------------ tennis

function TennisBall({ label }: { label?: string }) {
  return (
    <svg className="ls-t-ball" viewBox="0 0 12 12" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
      <circle cx="6" cy="6" r="5.5" fill="#D7EE4C" />
      <path d="M1.6 3.2 C 4 4.6, 4 7.4, 1.6 8.8 M10.4 3.2 C 8 4.6, 8 7.4, 10.4 8.8" fill="none" stroke="#FFFFFF" strokeWidth="1" />
    </svg>
  )
}

function TennisScoreCard({ score }: { score: TennisScore }) {
  const [first, second] = score.players
  const [wonFirst, wonSecond] = setsWon(score)
  const moment = tennisMoment(score)
  const live = score.setLabels.length - 1
  const code = (name: string) => surname(name).slice(0, 3).toUpperCase()
  // The side ahead in this game wears the accent (0, 15, 30, 40, AD).
  const rank = (points: string) => ['0', '15', '30', '40', 'AD'].indexOf((points || '0').toUpperCase())
  const ahead = rank(first.points) === rank(second.points) ? null : rank(first.points) > rank(second.points) ? 0 : 1

  return (
    <section className="ls-card ls-sport ls-t" data-sport="tennis" aria-label="Live score">
      <CourtArt />
      <div className="ls-t-body">
        <div className="ls-t-top">
          <p className="ls-meta ls-glass">
            <LiveMark />
            {score.currentSet && <span className="ls-meta-note">· {score.currentSet}</span>}
          </p>
          <span className="ls-t-sets ls-glass"><span>Sets</span> {wonFirst}-{wonSecond}</span>
        </div>

        <div className="ls-t-main">
          <div className="ls-t-table">
            <div className="ls-t-head">
              <span />
              <span>Player</span>
              {score.setLabels.map(label => <span key={label} className="ls-t-set">{label}</span>)}
            </div>
            {score.players.map((player, index) => (
              <div key={index} className="ls-t-row" data-serving={String(player.serving)}>
                <span className="ls-t-serve">{player.serving && <TennisBall label="Serving" />}</span>
                <span className="ls-t-name" title={player.name}>{player.name}</span>
                {score.setLabels.map((label, set) => {
                  const winner = setWinner(score, set)
                  const state = winner === null ? (set === live ? 'live' : '') : winner === index ? 'won' : 'lost'
                  return <span key={label} className="ls-t-set" data-state={state}>{player.sets[set] ?? ''}</span>
                })}
              </div>
            ))}
          </div>

          <div className="ls-t-point" role="img" aria-label={`Points in this game: ${first.name} ${first.points || '0'}, ${second.name} ${second.points || '0'}`}>
            <span className="ls-t-point-label">{score.pointLabel || 'Point'}</span>
            <span className="ls-t-score">
              <span className="ls-t-pts" data-ahead={String(ahead === 0)}>{first.points || '0'}</span>
              <span className="ls-t-colon" aria-hidden="true">:</span>
              <span className="ls-t-pts" data-ahead={String(ahead === 1)}>{second.points || '0'}</span>
            </span>
            <span className="ls-t-codes">{code(first.name)} · {code(second.name)}</span>
          </div>
        </div>

        {moment && (
          <div className="ls-t-moment">
            <TennisBall />
            {moment.label && <span className="ls-t-moment-label">{moment.label}</span>}
            <span className="ls-t-moment-note">{moment.note}</span>
          </div>
        )}
      </div>
    </section>
  )
}

/** A blue hard court seen from above: the surround, the lines, the net across the middle. */
function CourtArt() {
  return (
    <svg className="ls-art" viewBox="0 0 390 184" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect width="390" height="184" fill="#2F6E5A" />
      <rect x="16" y="10" width="358" height="164" fill="#2453A0" />
      <g fill="none" stroke="#FFFFFF" strokeOpacity=".5" strokeWidth="1.5" vectorEffect="non-scaling-stroke">
        <rect x="16" y="10" width="358" height="164" />
        <line x1="16" y1="30" x2="374" y2="30" />
        <line x1="16" y1="154" x2="374" y2="154" />
        <line x1="104" y1="30" x2="104" y2="154" />
        <line x1="286" y1="30" x2="286" y2="154" />
        <line x1="104" y1="92" x2="286" y2="92" />
        <line x1="16" y1="92" x2="22" y2="92" />
        <line x1="368" y1="92" x2="374" y2="92" />
      </g>
      <rect x="196.5" y="4" width="7" height="176" fill="#000000" fillOpacity=".18" />
      <rect x="193.5" y="4" width="3" height="176" fill="#FFFFFF" fillOpacity=".6" />
      <rect width="390" height="184" fill="#FFFFFF" fillOpacity=".04" />
    </svg>
  )
}

// ------------------------------------------------------------------------------------------------ football

function FootballScoreCard({ score }: { score: FootballScore }) {
  // A goal seen while the card is open marks the side that scored for a while; a first look marks nothing.
  const [scored, setScored] = useState<0 | 1 | null>(null)
  const seen = useRef(score.score)
  useEffect(() => {
    const side = goalFor(seen.current, score.score)
    seen.current = score.score
    setScored(side)
    if (side === null) return
    const timer = setTimeout(() => setScored(null), GOAL_MARK_MS)
    return () => clearTimeout(timer)
  }, [score.score])

  const half = matchHalf(score)
  const clock = matchClock(score.time)
  const teams = [score.team1, score.team2]

  return (
    <section className="ls-card ls-sport ls-f" data-sport="football" aria-label="Live score">
      <div className="ls-f-field">
        <PitchArt />
        <div className="ls-f-top">
          <p className="ls-meta ls-glass">
            <LiveMark />
            {half && <span className="ls-meta-note">· {half}</span>}
          </p>
          {score.halfTime && <span className="ls-f-ht ls-glass"><span>HT</span> {score.halfTime}</span>}
        </div>
        <div className="ls-f-main">
          <FootballTeam name={teams[0]} home scored={scored === 0} />
          <div className="ls-f-score">
            {score.goals ? (
              <span className="ls-f-line">
                <span className="ls-f-goals">{score.goals[0]}</span>
                <span className="ls-f-dash" aria-hidden="true">–</span>
                <span className="ls-f-goals">{score.goals[1]}</span>
              </span>
            ) : (
              <span className="ls-f-line ls-f-line-text">{score.score || 'v'}</span>
            )}
            {score.time && <span className="ls-f-clock">{score.time}</span>}
          </div>
          <FootballTeam name={teams[1]} home={false} scored={scored === 1} />
        </div>
      </div>

      {clock && (
        <div className="ls-f-time" role="img" aria-label={`Match clock ${clock.minute} of 90 minutes`}>
          <div className="ls-f-time-head">
            <span>Match clock</span>
            <span className="ls-f-time-left">
              {clock.minute < 90 && !clock.added ? `${score.time} · ${90 - clock.minute} min to go` : `${score.time} · Added time`}
            </span>
          </div>
          <div className="ls-f-track">
            <span className="ls-f-fill" style={{ width: `${(Math.min(90, clock.minute) / 90) * 100}%` }} />
            <span className="ls-f-half-mark" />
            <span className="ls-f-knob" style={{ left: `${(Math.min(90, clock.minute) / 90) * 100}%` }} />
          </div>
          <div className="ls-f-time-foot"><span>0'</span><span>HT</span><span>90'</span></div>
        </div>
      )}
    </section>
  )
}

function FootballTeam({ name, home, scored }: { name: string; home: boolean; scored: boolean }) {
  return (
    <div className="ls-f-team" data-scored={String(scored)}>
      <span className="ls-f-crest" data-home={String(home)} aria-hidden="true">{teamCode(name)}</span>
      <span className="ls-f-name" title={name}>{name}</span>
      {scored && <span className="ls-f-goal">Goal</span>}
    </div>
  )
}

/** A football pitch seen from above: stripes, the touchlines, the halfway line, centre circle, boxes and corner arcs. */
function PitchArt() {
  return (
    <svg className="ls-art" viewBox="0 0 390 166" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect width="390" height="166" fill="#17633A" />
      {Array.from({ length: 8 }, (_, index) => (
        <rect key={index} x={index * 52} width="26" height="166" fill="#FFFFFF" fillOpacity=".05" />
      ))}
      <g fill="none" stroke="#FFFFFF" strokeOpacity=".3" strokeWidth="1.5" vectorEffect="non-scaling-stroke">
        <rect x="8" y="8" width="374" height="150" />
        <line x1="195" y1="8" x2="195" y2="158" />
        <ellipse cx="195" cy="83" rx="42" ry="42" />
        <rect x="8" y="35" width="46" height="96" />
        <rect x="8" y="61" width="16" height="44" />
        <path d="M54 67 A 24 24 0 0 1 54 99" />
        <rect x="336" y="35" width="46" height="96" />
        <rect x="366" y="61" width="16" height="44" />
        <path d="M336 67 A 24 24 0 0 0 336 99" />
        <path d="M8 15 A 7 7 0 0 0 15 8" />
        <path d="M375 8 A 7 7 0 0 0 382 15" />
        <path d="M15 158 A 7 7 0 0 0 8 151" />
        <path d="M382 151 A 7 7 0 0 0 375 158" />
      </g>
      <g fill="#FFFFFF" fillOpacity=".4">
        <circle cx="195" cy="83" r="2.5" /><circle cx="36" cy="83" r="2" /><circle cx="354" cy="83" r="2" />
      </g>
    </svg>
  )
}
