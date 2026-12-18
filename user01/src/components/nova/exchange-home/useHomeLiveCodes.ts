import { useEffect, useMemo, useState } from 'react'
import type { EventItem } from '@/types'
import { marketOddsPoller } from '@/lib/marketOddsFeed'
import { homeLiveCandidates } from './homeSportsFeed'
import { isInPlay } from './useEventOdds'

/** The "started or starting soon" window moves with the clock. */
const RECHECK_MS = 60_000
/** Quotes that have not come back by then count as not in play, so a slow feed cannot hold the list in skeletons. */
const ANSWER_WAIT_MS = 8_000

/**
 * Which of the home's started matches are in play (owner 2026-12-18). The sports list never says, so every match that
 * started under a day ago or starts within the hour has its primary market watched on the shared odds snapshot poller
 * (the same requests the match cards make, batched); a quote in play puts the match on the home, a closed or idle one
 * keeps it off. `checking` is true until the first answers are in, while nothing is known to be live yet.
 */
export function useHomeLiveCodes(events: readonly EventItem[]) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), RECHECK_MS)
    return () => window.clearInterval(timer)
  }, [])
  const codes = useMemo(() => homeLiveCandidates(events, now), [events, now])
  const key = codes.join(',')

  const [quotes, setQuotes] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  useEffect(() => {
    if (!key) return
    const stops = key.split(',').map(code => marketOddsPoller.watch(code, false, market => {
      const live = isInPlay(market)
      setQuotes(previous => (previous.get(code) === live ? previous : new Map(previous).set(code, live)))
    }))
    return () => { for (const stop of stops) stop() }
  }, [key])

  const [waited, setWaited] = useState(false)
  useEffect(() => {
    if (waited) return
    const timer = window.setTimeout(() => setWaited(true), ANSWER_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [waited])

  const liveCodes = useMemo(() => new Set(codes.filter(code => quotes.get(code) === true)), [codes, quotes])
  const checking = !waited && liveCodes.size === 0 && codes.some(code => !quotes.has(code))
  return { liveCodes, checking }
}
