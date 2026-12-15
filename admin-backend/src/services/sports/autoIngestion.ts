import { eventHasAnyAllowedProviderMarket, ingestMarketType, NO_ALLOWED_MARKETS_REASON } from '@src/repos/sports/ingestMarketAllowlist.js'

/**
 * Sports auto ingestion: adds the provider's matches for one sport to the DB, as Sports Builder → Auto sets it up.
 * Owner 2026-12-15: only matches that start today or tomorrow (IST, the day of the run and the next) are added, so a
 * run on 15 Dec adds 15 + 16 Dec and a run on 16 Dec adds 16 + 17 Dec. A config with no leagues chosen reads every
 * league the feed lists for the sport, so new tournaments come in by themselves.
 * Both "Run Now" (runAutoSportsIngestion) and the scheduled worker (autoIngestionWorker.ts) run this.
 * Existing rows keep their status (the upserts do not write it), so a match the event auto-close or an admin set
 * inactive is not brought back.
 */

const IST_OFFSET_MS = 330 * 60_000
const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
/** A failed run is tried again after this, or after the frequency when that is shorter. */
export const AUTO_INGEST_FAILURE_RETRY_MS = 15 * 60_000
const MARKETS_FAILED_REASON = 'Markets request failed'
const SAVE_FAILED_REASON = 'Could not be saved'

export function istDayKey(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10)
}

export function autoIngestWindowDays(nowMs: number): [string, string] {
  return [istDayKey(nowMs), istDayKey(nowMs + DAY_MS)]
}

export function startsInAutoIngestWindow(openDate: unknown, nowMs: number): boolean {
  if (openDate === null || openDate === undefined || openDate === '') return false
  const ms = new Date(openDate as string).getTime()
  if (!Number.isFinite(ms)) return false
  return autoIngestWindowDays(nowMs).includes(istDayKey(ms))
}

export type AutoConfigSchedule = {
  active: boolean | null
  lastRunAt: Date | null
  lastRunStatus: string | null
  frequencyHours: number | null
}

/** When the config runs next; null when it never ran (it is due at once). */
export function nextAutoRunAt(config: AutoConfigSchedule): Date | null {
  if (!config.lastRunAt) return null
  const frequencyMs = Math.max(1, Number(config.frequencyHours) || 6) * HOUR_MS
  const waitMs = config.lastRunStatus === 'failure' ? Math.min(frequencyMs, AUTO_INGEST_FAILURE_RETRY_MS) : frequencyMs
  return new Date(config.lastRunAt.getTime() + waitMs)
}

export function isAutoConfigDue(config: AutoConfigSchedule, nowMs: number): boolean {
  if (!config.active) return false
  const next = nextAutoRunAt(config)
  return next === null || nowMs >= next.getTime()
}

export type SkippedEvent = { leagueCode: string; leagueName: string; eventCode: string; eventName: string; reason: string }

export type AutoRunSummary = {
  status: 'success' | 'failure'
  leaguesAdded: number
  eventsAdded: number
  marketsAdded: number
  runnersAdded: number
  skippedEventsCount: number
  skippedEvents: SkippedEvent[]
  errorMessage: string | null
}

export interface AutoIngestionDeps {
  now: () => number
  getSportCode: (sportId: string) => Promise<string>
  /**
   * The provider league codes for a config's saved leagues. Before 2026-12-15 the Auto tab saved the DB league id
   * (sports_leagues.id), which the feed does not know (it answers []); those are turned into their league_code.
   */
  resolveLeagueCodes: (values: string[]) => Promise<string[]>
  listLeagues: (sportCode: string) => Promise<any[]>
  listEvents: (leagueCode: string) => Promise<any[]>
  listMarkets: (eventCode: string) => Promise<any[]>
  upsertLeague: (input: { sportId: string; leagueCode: string; key: string; name: string }) => Promise<string>
  upsertEvent: (input: { leagueId: string; eventCode: string; key: string; name: string; startTime: string | null }) => Promise<string>
  upsertMarket: (input: { eventId: string; marketCode: string; name: string; type: string }) => Promise<string | null>
  upsertRunner: (input: { marketId: string; selectionCode: string; name: string; sort: number }) => Promise<unknown>
  /** Writes the run history row and marks the config running; returns the run id. */
  startRun: (whitelabelId: string, sportId: string) => Promise<string>
  /** Completes the run history row and the config's last run. */
  finishRun: (runId: string, whitelabelId: string, sportId: string, summary: AutoRunSummary) => Promise<void>
}

export type AutoIngestionResult = {
  success: boolean
  message: string
  leaguesUpserted: number
  eventsUpserted: number
  marketsUpserted: number
  runnersUpserted: number
  skippedEventsCount: number
  skippedEvents: SkippedEvent[]
  skippedMarketsCount: number
  outsideWindowCount: number
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)
const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count === 1 ? word : many}`

export async function runAutoIngestion(
  deps: AutoIngestionDeps,
  input: { whitelabelId: string; sportId: string; leagueCodes: string[] | null | undefined },
): Promise<AutoIngestionResult> {
  const { whitelabelId, sportId } = input
  const nowMs = deps.now()
  const [today, tomorrow] = autoIngestWindowDays(nowMs)
  const saved = [...new Set((input.leagueCodes ?? []).map((code) => String(code).trim()).filter(Boolean))]
  const runId = await deps.startRun(whitelabelId, sportId)

  const upsertedLeagues = new Set<string>()
  const skippedEvents: SkippedEvent[] = []
  let eventsUpserted = 0
  let marketsUpserted = 0
  let runnersUpserted = 0
  let skippedMarkets = 0
  let outsideWindow = 0
  let failedLeagues = 0
  let failure: string | null = null

  try {
    const chosen = saved.length
      ? [...new Set((await deps.resolveLeagueCodes(saved)).map((code) => String(code ?? '').trim()).filter(Boolean))]
      : []
    const sportCode = String((await deps.getSportCode(sportId)) ?? '').trim()
    let leagueNames: Record<string, string> = {}
    let leagueCodes = chosen
    if (chosen.length === 0) {
      if (!sportCode) throw new Error('This sport has no provider code, so its leagues cannot be listed')
      const leagues = await deps.listLeagues(sportCode)
      leagueNames = Object.fromEntries((leagues || []).map((it: any) => [String(it?.competition?.id ?? ''), String(it?.competition?.name ?? '')]))
      leagueCodes = [...new Set(Object.keys(leagueNames).filter(Boolean))]
    } else if (sportCode) {
      try {
        const leagues = await deps.listLeagues(sportCode)
        leagueNames = Object.fromEntries((leagues || []).map((it: any) => [String(it?.competition?.id ?? ''), String(it?.competition?.name ?? '')]))
      } catch { /* chosen leagues keep their code as name */ }
    }

    for (const leagueCode of leagueCodes) {
      const leagueName = leagueNames[leagueCode] || leagueCode
      let events: any[]
      try {
        events = (await deps.listEvents(leagueCode)) || []
      } catch {
        failedLeagues++
        continue
      }
      let dbLeagueId: string | null = null
      for (const item of events) {
        const eventCode = String(item?.event?.id ?? '').trim()
        const eventName = String(item?.event?.name ?? '')
        const openDate = item?.event?.openDate
        if (!eventCode) continue
        if (!startsInAutoIngestWindow(openDate, nowMs)) {
          outsideWindow++
          continue
        }
        let markets: any[]
        try {
          markets = (await deps.listMarkets(eventCode)) || []
        } catch {
          skippedEvents.push({ leagueCode, leagueName, eventCode, eventName, reason: MARKETS_FAILED_REASON })
          continue
        }
        if (!eventHasAnyAllowedProviderMarket(markets)) {
          skippedEvents.push({ leagueCode, leagueName, eventCode, eventName, reason: NO_ALLOWED_MARKETS_REASON })
          continue
        }
        try {
          if (!dbLeagueId) {
            dbLeagueId = await deps.upsertLeague({ sportId, leagueCode, key: slugify(leagueName), name: leagueName })
            upsertedLeagues.add(leagueCode)
          }
          const dbEventId = await deps.upsertEvent({
            leagueId: dbLeagueId,
            eventCode,
            key: slugify(eventName),
            name: eventName,
            startTime: new Date(openDate).toISOString(),
          })
          eventsUpserted++
          for (const market of markets) {
            // Match Odds and Bookmaker markets are stored (each as its own type); everything else is skipped.
            const marketType = ingestMarketType(market)
            if (!marketType) { skippedMarkets++; continue }
            const marketId = await deps.upsertMarket({
              eventId: dbEventId,
              marketCode: String(market?.marketId ?? ''),
              name: String(market?.marketName ?? 'Market'),
              type: marketType,
            })
            if (!marketId) { skippedMarkets++; continue }
            marketsUpserted++
            for (const runner of (market?.runners || [])) {
              await deps.upsertRunner({
                marketId,
                selectionCode: String(runner?.selectionId ?? ''),
                name: String(runner?.runnerName ?? 'Runner'),
                sort: Number(runner?.sortPriority ?? 999),
              })
              runnersUpserted++
            }
          }
        } catch {
          skippedEvents.push({ leagueCode, leagueName, eventCode, eventName, reason: SAVE_FAILED_REASON })
        }
      }
    }
    if (leagueCodes.length > 0 && failedLeagues === leagueCodes.length) throw new Error('No league could be read from the sports feed')
  } catch (error) {
    failure = errorText(error)
  }

  const summary: AutoRunSummary = {
    status: failure ? 'failure' : 'success',
    leaguesAdded: upsertedLeagues.size,
    eventsAdded: eventsUpserted,
    marketsAdded: marketsUpserted,
    runnersAdded: runnersUpserted,
    skippedEventsCount: skippedEvents.length,
    skippedEvents,
    errorMessage: failure,
  }
  await deps.finishRun(runId, whitelabelId, sportId, summary)

  const notes = [
    `Matches starting ${today} and ${tomorrow} (IST)`,
    outsideWindow ? `${plural(outsideWindow, 'match', 'matches')} on other days left out` : '',
    skippedEvents.length ? `${plural(skippedEvents.length, 'match', 'matches')} skipped` : '',
    skippedMarkets ? `${plural(skippedMarkets, 'market')} skipped (not in allowlist)` : '',
    failedLeagues ? `${plural(failedLeagues, 'league')} could not be read` : '',
  ].filter(Boolean).join('. ')
  const message = failure
    ? `Auto ingestion failed: ${failure}. ${notes}.`
    : `Auto ingestion completed: ${plural(upsertedLeagues.size, 'league')}, ${plural(eventsUpserted, 'event')}, ${plural(marketsUpserted, 'market')} and ${plural(runnersUpserted, 'runner')} added. ${notes}.`

  return {
    success: !failure,
    message,
    leaguesUpserted: upsertedLeagues.size,
    eventsUpserted,
    marketsUpserted,
    runnersUpserted,
    skippedEventsCount: skippedEvents.length,
    skippedEvents,
    skippedMarketsCount: skippedMarkets,
    outsideWindowCount: outsideWindow,
  }
}
