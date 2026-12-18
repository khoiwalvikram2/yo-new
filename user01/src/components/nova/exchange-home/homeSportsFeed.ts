import type { EventItem } from '@/types'
import { isStale, startOf } from './exchangeShared'

/** A feed can put a match in play a little before its listed start, so matches starting within the hour are asked too. */
export const SOON_MS = 60 * 60 * 1000

/**
 * Owner 2026-12-18 (gamx + asiasport247): the home lists live matches only, earliest start first; upcoming ones stay
 * on Sports and in Up next. A match is live when the feed list says so or when its odds quote is in play (`liveCodes`:
 * primary market codes the odds snapshot reports in play), because the list itself never marks a match in play.
 */
export function selectHomeSportsEvents(events: readonly EventItem[], liveCodes: ReadonlySet<string> = new Set()): EventItem[] {
  return events
    .filter(event => Number.isFinite(startOf(event)) && (event.isLive || (Boolean(event.primaryMarketCode) && liveCodes.has(event.primaryMarketCode!))))
    .sort((a, b) => startOf(a) - startOf(b))
}

/** Primary market codes whose odds quote is asked whether the match is in play: started (under a day ago) or soon. */
export function homeLiveCandidates(events: readonly EventItem[], now = Date.now()): string[] {
  const codes = new Set<string>()
  for (const event of events) {
    const start = startOf(event)
    if (!event.primaryMarketCode || event.isLive || !Number.isFinite(start)) continue
    if (start <= now + SOON_MS && !isStale(event, now)) codes.add(event.primaryMarketCode)
  }
  return [...codes].sort()
}
