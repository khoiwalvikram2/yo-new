import type { MatchOddsSnapshot } from './sportsEventAutoClose.js'

/** The gateway can queue a provider call for up to 45 s before its own 10 s request timeout. */
const REQUEST_TIMEOUT_MS = 60_000

export interface EventAutoCloseGateway {
  feedHealthy: () => Promise<boolean>
  listSportLeagueCodes: (sportCode: string) => Promise<ReadonlySet<string>>
  listLeagueEventCodes: (leagueCode: string) => Promise<ReadonlySet<string>>
  matchOddsSnapshots: (marketCodes: string[]) => Promise<ReadonlyMap<string, MatchOddsSnapshot>>
  providerMarketStatus: (eventCode: string, marketCode: string) => Promise<string | null | undefined>
}

/** The same gateway the auto-result worker reads (SPORTS_API_BASE_URL), so no new server setting is needed. */
export function sportsFeedBaseUrl(): string {
  return String(process.env.SPORTS_API_BASE_URL || process.env.SPORTS_FEED_BASE_URL || 'http://174.138.121.69').trim().replace(/\/+$/, '')
}

/**
 * Gateway reads for one auto-close cycle. Once the gateway cannot be reached, the rest of the cycle skips it
 * instead of waiting out a timeout on every call.
 */
export function createEventAutoCloseGateway(signal: AbortSignal): EventAutoCloseGateway {
  let unreachable = false

  async function gatewayJson(path: string, params: Record<string, string>): Promise<any> {
    if (unreachable) throw new Error('Gateway unreachable this cycle')
    const url = new URL(sportsFeedBaseUrl() + path)
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
    let response: Response
    try {
      response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) })
    } catch (error) {
      unreachable = true
      throw error
    }
    if (!response.ok) throw new Error(`Gateway ${path} failed: HTTP ${response.status}`)
    return response.json()
  }

  return {
    /** The gateway's api4data socket is connected (its /health reports a fresh heartbeat). */
    async feedHealthy() {
      try {
        const body = await gatewayJson('/health', {})
        return body?.status === 'ok' && body?.feed?.connected === true
      } catch {
        return false
      }
    },

    async listSportLeagueCodes(sportCode) {
      const body = await gatewayJson('/get-leagues', { sport_id: sportCode })
      if (!Array.isArray(body)) throw new Error('Invalid gateway league list')
      return new Set(body.map((row: any) => String(row?.competition?.id ?? '').trim()).filter(Boolean))
    },

    async listLeagueEventCodes(leagueCode) {
      const body = await gatewayJson('/get-events', { league_id: leagueCode })
      if (!Array.isArray(body)) throw new Error('Invalid gateway event list')
      return new Set(body.map((row: any) => String(row?.event?.id ?? '').trim()).filter(Boolean))
    },

    /** Socket-fed snapshots: no provider call while the feed is connected and the snapshot is current. */
    async matchOddsSnapshots(marketCodes) {
      const body = await gatewayJson('/get-market-odds', { market_ids: marketCodes.join(','), snapshot_only: 'true' })
      if (body?.meta?.code !== 200 || !Array.isArray(body?.data)) throw new Error('Invalid gateway odds response')
      const snapshots = new Map<string, MatchOddsSnapshot>()
      for (const row of body.data) {
        const code = String(row?.marketId ?? '').trim()
        if (!code) continue
        const status = String(row?.status ?? '').trim().toUpperCase()
        // The gateway's "no data" placeholder is a SUSPENDED row with snapshotAvailable false.
        snapshots.set(code, status === 'CLOSED' ? 'closed'
          : row?.snapshotAvailable === false ? 'unavailable'
          : status === 'OPEN' ? 'open' : 'suspended')
      }
      return snapshots
    },

    /** One provider REST call through the gateway's shared rate gate; callers ration it. */
    async providerMarketStatus(eventCode, marketCode) {
      try {
        const body = await gatewayJson('/get-market-results', { event_id: eventCode, market_ids: marketCode })
        if (body?.meta?.code !== 200 || !Array.isArray(body?.data)) return undefined
        const row = body.data.find((item: any) => item && String(item.marketId ?? '') === marketCode)
        const status = typeof row?.status === 'string' ? row.status.trim() : ''
        return status || null
      } catch {
        return undefined
      }
    },
  }
}
