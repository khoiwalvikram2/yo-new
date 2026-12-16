import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, ChevronUp, Dices, Flame, LoaderCircle, Play, Rocket } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCrashGames, type CrashGame } from '../../casino/useCrashGames'
import { useLaunchGame } from '../../casino/useLaunchGame'
import './crash-zone.css'

/** Games that take turns in the crash round (one per round, its picture behind the graph). */
const ROUND_GAMES = 8
/** Games in the row before "See all": phones show the first 12 (crash-zone.css), wider screens the mosaic of 20. */
const ROW_LIMIT = 20

/**
 * The home page Crash Zone (ported from gw's CrashArena, owner 2026-12-05): a dark night-sky panel in both themes,
 * a little crash round playing in a graph, and the games beside it (phones: two rows scrolling sideways; wider: a
 * mosaic, every fifth game a big tile). "See all" opens every game in place; the section is left out with no games.
 */
export default function CrashZone() {
  const { t } = useTranslation()
  const titleId = useId()
  const listId = useId()
  const { items, total, loading, error, hasMore, loadMore, retry } = useCrashGames()
  const [expanded, setExpanded] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  const syncEdges = useCallback(() => {
    const el = trackRef.current
    if (el) setEdges({ start: el.scrollLeft <= 1, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 })
  }, [])
  useEffect(() => {
    if (expanded) return
    syncEdges()
    window.addEventListener('resize', syncEdges)
    return () => window.removeEventListener('resize', syncEdges)
  }, [expanded, items.length, syncEdges])

  if (items.length === 0) return null

  const scrollBy = (direction: 1 | -1) => {
    const el = trackRef.current
    if (el) el.scrollBy({ left: direction * Math.round(el.clientWidth * 0.8), behavior: 'smooth' })
  }
  const toggle = () => {
    setExpanded(open => !open)
    window.setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }
  const row = items.slice(0, ROW_LIMIT)
  const more = typeof total === 'number' ? Math.max(0, total - Math.min(row.length, 12)) : 0

  return <section ref={sectionRef} className={`cz${expanded ? ' is-expanded' : ''}`} aria-labelledby={titleId} data-real-adapter="crash-zone">
    <span className="cz-stars" aria-hidden="true" />
    <div className="cz-head">
      <span className="cz-pill"><Rocket aria-hidden="true" />{t('crashZone.badge')}</span>
      <div className="cz-actions">
        <button type="button" className="cz-see-all" aria-expanded={expanded} aria-controls={listId} onClick={toggle}>
          {expanded ? t('crashZone.showLess') : t('crashZone.seeAll')}
          {!expanded && typeof total === 'number' && <span className="cz-count">{total}</span>}
          {expanded ? <ChevronUp aria-hidden="true" /> : <ArrowUpRight aria-hidden="true" />}
        </button>
        {!expanded && <div className="cz-arrows">
          <button type="button" aria-label={t('crashZone.scrollLeft')} disabled={edges.start} onClick={() => scrollBy(-1)}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" aria-label={t('crashZone.scrollRight')} disabled={edges.end} onClick={() => scrollBy(1)}><ChevronRight aria-hidden="true" /></button>
        </div>}
      </div>
    </div>
    <h2 id={titleId} className="cz-title">{t('crashZone.title')}</h2>
    <p className="cz-tagline">{t('crashZone.tagline')}</p>

    {expanded
      ? <div id={listId} className="cz-all">
        <div className="cz-all-grid">{items.map(game => <CrashTile key={game.id} game={game} variant="card" />)}</div>
        {hasMore && <LoadMoreSentinel loading={loading} onVisible={loadMore} />}
        {loading && <div className="cz-loading" role="status"><LoaderCircle className="cz-spinner" aria-hidden="true" /><span className="sr-only">{t('nova.loadingCasino')}</span></div>}
        {error && <div className="cz-feedback"><p role="alert">{error}</p><button type="button" onClick={retry} disabled={loading}>{t('casinoLounge.retry')}</button></div>}
        {hasMore && !loading && !error && <button type="button" className="cz-more" onClick={loadMore}>{t('casinoLounge.more')}</button>}
      </div>
      : <div className="cz-body">
        <CrashGraph games={items.filter(game => game.image).slice(0, ROUND_GAMES)} />
        <div className="cz-games">
          <div id={listId} ref={trackRef} className="cz-track" onScroll={syncEdges}>
            <div className={`cz-grid${row.length <= 2 ? ' is-one-row' : ''}`}>
              {row.map((game, index) => <CrashTile key={game.id} game={game} variant={index % 5 === 0 ? 'big' : 'small'} />)}
              <button type="button" className="cz-see-all-tile" onClick={toggle}>
                <span className="cz-see-all-icon" aria-hidden="true"><ArrowUpRight /></span>
                <strong>{t('crashZone.seeAll')}{typeof total === 'number' && <span className="cz-see-all-total"> ({total})</span>}</strong>
                {more > 0 && <small className="cz-see-all-more">{t('crashZone.moreGames', { count: more })}</small>}
                <small className="cz-see-all-hint">{t('crashZone.viewAll')}</small>
              </button>
            </div>
          </div>
        </div>
      </div>}
  </section>
}

/* ------------------------------------------------------------------ tiles */

function CrashTile({ game, variant }: { game: CrashGame; variant: 'big' | 'small' | 'card' }) {
  const { t } = useTranslation()
  const { launch, loading, error } = useLaunchGame(game.gameId)
  const errorId = useId()
  return <div className={`cz-cell is-${variant}`}>
    <button type="button" className="cz-tile" disabled={loading} onClick={() => void launch()}
      aria-label={t('crashZone.play', { title: game.title, provider: game.provider })} aria-describedby={error ? errorId : undefined}>
      <CrashArt src={game.image} />
      {variant === 'big' && <span className="cz-top-pick"><Flame aria-hidden="true" />{t('crashZone.topPick')}</span>}
      <span className="cz-caption"><strong>{game.title}</strong><small>{game.provider}</small></span>
      <span className="cz-play" aria-hidden="true">{loading ? <LoaderCircle className="cz-spinner" /> : <Play fill="currentColor" />}</span>
      {loading && <span className="sr-only" role="status">{t('casinoLounge.opening')}</span>}
    </button>
    {error && <p id={errorId} className="cz-launch-error" role="alert">{error}</p>}
  </div>
}

/** The game's picture filling its tile; the dice stands in while it loads, and when it is missing or fails. */
function CrashArt({ src }: { src: string }) {
  const [state, setState] = useState<{ url: string; status: 'loaded' | 'failed' } | null>(null)
  const loaded = state?.url === src && state.status === 'loaded'
  const failed = !src || (state?.url === src && state.status === 'failed')
  return <>
    {!loaded && <span className={`cz-art-placeholder${failed ? '' : ' is-loading'}`} aria-hidden="true"><Dices /></span>}
    {!failed && <img className={`cz-art${loaded ? ' is-loaded' : ''}`} src={src} alt="" loading="lazy" decoding="async"
      onLoad={() => setState({ url: src, status: 'loaded' })} onError={() => setState({ url: src, status: 'failed' })} />}
  </>
}

/** "See all": the next page loads as the end of the list comes on screen (the button under it does the same). */
function LoadMoreSentinel({ loading, onVisible }: { loading: boolean; onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(onVisible)
  latest.current = onVisible
  useEffect(() => {
    const el = ref.current
    if (!el || loading || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) latest.current() }, { rootMargin: '240px 0px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [loading])
  return <div ref={ref} className="cz-sentinel" aria-hidden="true" />
}

/* --------------------------------------------------------- the crash round */

/** Where each round crashes; the rounds go through this list over and over. */
const ROUNDS = [2.47, 1.32, 5.86, 3.14, 11.2, 1.78, 4.05, 2.02, 7.38]
const CRASHED_MS = 1500
const NEXT_MS = 900
const flightMs = (crashAt: number) => 1800 + 1500 * Math.log(crashAt)

/**
 * A crash round on a loop: the rocket climbs along the curve while the multiplier counts up, crashes, and after a
 * moment the next round starts. Each round belongs to one of the section's games: its picture fills the graph, its
 * name sits in the corner, and a tap opens it. It plays while on screen and the tab is visible; with reduced motion
 * it stays still. The curve is drawn straight into the DOM each frame; React re-renders only when the game changes.
 */
function CrashGraph({ games }: { games: CrashGame[] }) {
  const { t } = useTranslation()
  const [shownRound, setShownRound] = useState(0)
  const game = games.length > 0 ? games[shownRound % games.length] : undefined
  const { launch, loading, error } = useLaunchGame(game?.gameId)
  const boxRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const curveRef = useRef<SVGPathElement>(null)
  const areaRef = useRef<SVGPathElement>(null)
  const rocketRef = useRef<HTMLSpanElement>(null)
  const multRef = useRef<HTMLSpanElement>(null)
  const statusRef = useRef<HTMLSpanElement>(null)
  const fillId = `cz-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const labels = useRef({ fly: '', crash: '', next: '', still: '' })
  labels.current = { fly: t('crashZone.flying'), crash: t('crashZone.crashed'), next: t('crashZone.nextRound'), still: t('crashZone.cashOut') }

  useEffect(() => {
    const box = boxRef.current, svg = svgRef.current, curve = curveRef.current, area = areaRef.current
    const rocket = rocketRef.current, mult = multRef.current, status = statusRef.current
    if (!box || !svg || !curve || !area || !rocket || !mult || !status) return

    let width = box.clientWidth
    let height = box.clientHeight
    let round = 0
    let phase: 'fly' | 'crash' | 'next' = 'fly'
    let phaseStart = performance.now()
    let progress = 0
    let frame = 0
    let pausedAt: number | null = performance.now()
    let onScreen = false

    const crashAt = () => ROUNDS[round % ROUNDS.length]
    const point = (p: number, c: number): [number, number] => {
      const left = 14
      const right = Math.max(34, width * 0.1)
      const top = Math.min(56, height * 0.36)
      const bottom = 14
      const rise = (Math.pow(c, p) - 1) / (c - 1)
      return [left + p * (width - left - right), height - bottom - rise * (height - top - bottom)]
    }

    const draw = (p: number) => {
      const c = crashAt()
      const steps = Math.max(2, Math.ceil(p * 56))
      const points: Array<[number, number]> = []
      for (let i = 0; i <= steps; i += 1) points.push(point((p * i) / steps, c))
      const line = `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')}`
      const [tipX, tipY] = points[points.length - 1]
      const [startX] = points[0]
      curve.setAttribute('d', line)
      area.setAttribute('d', `${line} L${tipX.toFixed(1)} ${height - 14} L${startX.toFixed(1)} ${height - 14} Z`)
      const [prevX, prevY] = point(Math.max(0, p - 0.03), c)
      const climb = (Math.atan2(prevY - tipY, tipX - prevX) * 180) / Math.PI
      // The rocket icon points up and to the right (45°); turn it to follow the curve.
      rocket.style.transform = `translate(${tipX.toFixed(1)}px, ${tipY.toFixed(1)}px) translate(-50%, -50%) rotate(${(45 - climb).toFixed(1)}deg)`
      const value = Math.pow(c, p)
      mult.textContent = `${value.toFixed(2)}x`
      box.dataset.tier = value >= 10 ? '3' : value >= 2 ? '2' : '1'
    }

    const setPhase = (next: typeof phase, now: number) => {
      phase = next
      phaseStart = now
      box.dataset.phase = next
      status.textContent = labels.current[next]
      if (next === 'next') {
        // The next round's game comes in while the counter is back at the start.
        setShownRound(round + 1)
        mult.textContent = '1.00x'
        box.dataset.tier = '1'
      }
    }

    const tick = (now: number) => {
      const elapsed = now - phaseStart
      if (phase === 'fly') {
        progress = Math.min(1, elapsed / flightMs(crashAt()))
        draw(progress)
        if (progress >= 1) setPhase('crash', now)
      } else if (phase === 'crash') {
        if (elapsed >= CRASHED_MS) setPhase('next', now)
      } else if (elapsed >= NEXT_MS) {
        round += 1
        progress = 0
        setPhase('fly', now)
        draw(0)
      }
      frame = requestAnimationFrame(tick)
    }

    const resizeSvg = () => {
      width = box.clientWidth
      height = box.clientHeight
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
      draw(progress)
    }
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resizeSvg)

    // Reduced motion (or no animation frames at all): one still frame of a round in flight.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof requestAnimationFrame !== 'function') {
      round = 3
      progress = 1
      setPhase('fly', performance.now())
      status.textContent = labels.current.still
      resizeSvg()
      resizeObserver?.observe(box)
      return () => resizeObserver?.disconnect()
    }

    const play = () => {
      if (pausedAt === null || !onScreen || document.hidden) return
      phaseStart += performance.now() - pausedAt
      pausedAt = null
      frame = requestAnimationFrame(tick)
    }
    const pause = () => {
      if (pausedAt !== null) return
      pausedAt = performance.now()
      cancelAnimationFrame(frame)
    }

    setPhase('fly', performance.now())
    resizeSvg()
    resizeObserver?.observe(box)
    const viewObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      onScreen = Boolean(entry?.isIntersecting)
      if (onScreen) play()
      else pause()
    })
    if (viewObserver) viewObserver.observe(box)
    else { onScreen = true; play() }
    const onVisibility = () => (document.hidden ? pause() : play())
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelAnimationFrame(frame)
      resizeObserver?.disconnect()
      viewObserver?.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return <div ref={boxRef} className="cz-graph" data-phase="fly" data-tier="1">
    {/* The round's game: its picture (cross-fading to the next one between rounds), darkened so the graph reads. */}
    <span className="cz-graph-art" aria-hidden="true">
      {games.map(item => <span key={item.id} className={`cz-graph-shot${game === item ? ' is-current' : ''}`}><CrashArt src={item.image} /></span>)}
      <span className="cz-graph-shade" />
      <span className="cz-graph-grid" />
    </span>

    <svg ref={svgRef} className="cz-graph-svg" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" className="cz-stop-a" />
          <stop offset="100%" className="cz-stop-b" />
        </linearGradient>
      </defs>
      <path ref={areaRef} className="cz-area" fill={`url(#${fillId})`} />
      <path ref={curveRef} className="cz-curve" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>

    <span ref={rocketRef} className="cz-rocket" aria-hidden="true">
      <span className="cz-flame" />
      <Rocket className="cz-rocket-icon" strokeWidth={1.6} />
      <span className="cz-burst" />
    </span>

    <span className="cz-readout" aria-hidden="true">
      <span ref={multRef} className="cz-mult">1.00x</span>
      <span ref={statusRef} className="cz-status">{labels.current.fly}</span>
    </span>

    {game && <>
      <button type="button" className="cz-graph-open" disabled={loading} onClick={() => void launch()}
        aria-label={t('crashZone.play', { title: game.title, provider: game.provider })} />
      <span key={`name-${shownRound}`} className="cz-graph-name" aria-hidden="true">
        <span className="cz-graph-name-play">{loading ? <LoaderCircle className="cz-spinner" /> : <Play fill="currentColor" />}</span>
        <span className="cz-graph-name-text">{game.title}</span>
      </span>
      {error && <p className="cz-graph-error" role="alert">{error}</p>}
    </>}
  </div>
}
