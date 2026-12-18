/**
 * Live scorecard proxy (cricket, tennis, football), ported from gw (owner 2026-12-17, asiasport247). The provider only
 * answers whitelisted server IPs (never browsers), so players ask us; one provider call per event per CACHE_MS, shared
 * by every viewer. SCORECARD_API_URL in this server's .env turns it on (e.g. https://card.hr08bets.in/ap/getScoreClean,
 * event_id is appended); unset = no scorecard on this server's sites.
 *
 * Key-based API (owner 2026-12-18, gamxstudio): SCORECARD_API_URL=http://<host>/api/scorecard/{eventId} puts the
 * event id in the path, and SCORECARD_API_KEY goes out as the x-api-key header (server only, never to a browser).
 * It answers { success, live, sport, score, tvUrl }: score has the getScoreClean shape and is passed on only while
 * live is true.
 */
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'

const CACHE_MS = 3_000
const TIMEOUT_MS = 5_000
const WARN_EVERY_MS = 60_000
/** Betfair event ids, as stored in sports_events.event_code. */
export const BETFAIR_EVENT_ID = /^\d{5,15}$/

/** The provider URL from SCORECARD_API_URL, or null when unset or not an http(s) URL (scorecard off). */
export function scorecardApiUrlSetting(env: { SCORECARD_API_URL?: string } = process.env): string | null {
  const value = typeof env.SCORECARD_API_URL === 'string' ? env.SCORECARD_API_URL.trim() : ''
  if (!value) return null
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:' || protocol === 'http:' ? value : null
  } catch {
    return null
  }
}

/** The provider key from SCORECARD_API_KEY (sent as x-api-key), or null when unset or blank. */
export function scorecardApiKeySetting(env: { SCORECARD_API_KEY?: string } = process.env): string | null {
  const value = typeof env.SCORECARD_API_KEY === 'string' ? env.SCORECARD_API_KEY.trim() : ''
  return value || null
}

/** {eventId} in the provider URL marks where the event id goes in the path. */
const EVENT_ID_PLACEHOLDER = '{eventId}'

export interface ScorecardSource {
  /**
   * e.g. https://card.hr08bets.in/ap/getScoreClean (event_id is appended), or
   * http://<host>/api/scorecard/{eventId} (the id goes in the path)
   */
  baseUrl: string
  /** Sent as x-api-key when set. */
  apiKey?: string | null
  /** True when the event is in our catalogue: unknown ids never reach the provider. */
  eventExists: (eventCode: string) => Promise<boolean>
  fetchImpl?: typeof fetch
  now?: () => number
  warn?: (message: string) => void
}

/**
 * GET with only the two headers curl sends. Node's own fetch adds accept-language, sec-fetch-mode,
 * accept-encoding and a "node" user agent, and to that request the provider answered
 * "No score available" while curl, from the same server at the same moment, got the live score
 * (gw main server, 2026-10-13). So the request that is known to work is the one we send.
 */
export const curlLikeFetch = ((input: URL | string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) =>
  new Promise<Response>((resolve, reject) => {
    const url = new URL(String(input))
    const send = url.protocol === 'http:' ? httpRequest : httpsRequest
    const headers = { accept: '*/*', 'user-agent': 'curl/8.5.0', ...init?.headers }
    const req = send(url, { method: 'GET', headers, signal: init?.signal }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => {
        const status = res.statusCode ?? 502
        // Response refuses a body on these, and a status outside 200-599 altogether.
        const bodiless = status === 204 || status === 205 || status === 304
        resolve(new Response(bodiless ? null : Buffer.concat(chunks), { status: status >= 200 && status <= 599 ? status : 502 }))
      })
    })
    req.on('error', reject)
    req.end()
  })) as unknown as typeof fetch

/** How the provider answered: a score, its normal "No score available", anything else, or no answer at all. */
export type ScorecardVerdict = 'DATA RECEIVED' | 'NO DATA' | 'ERROR' | 'REQUEST FAILED'

/** One request to the provider and its reply exactly as it came. */
export interface ScorecardProbe {
  /** null only when the base URL itself is not a URL */
  url: URL | null
  verdict: ScorecardVerdict
  /** null when no reply came (network failure, timeout) */
  status: number | null
  /** the reply body, or why the request failed */
  text: string
  /** the reply parsed as JSON; null when it is not JSON */
  body: any
}

/** The key-based API wraps the score: { success, live, sport, score, tvUrl }. */
function isLiveWrapper(body: any): boolean {
  return Boolean(body) && typeof body === 'object' && 'live' in body && 'score' in body
}

/** The score to show: the wrapper's score while live, otherwise the reply itself. */
export function scorecardScore(body: any): unknown | null {
  if (!isLiveWrapper(body)) return body
  const score = body.live === true ? body.score : null
  return score && typeof score === 'object' && score.success !== false ? score : null
}

/** Asks the provider once about an event, uncached, and sorts the reply. Never throws. */
export async function probeScorecard(
  baseUrl: string,
  eventCode: string,
  fetchImpl: typeof fetch = curlLikeFetch,
  apiKey: string | null = null,
): Promise<ScorecardProbe> {
  let url: URL | null = null
  try {
    if (baseUrl.includes(EVENT_ID_PLACEHOLDER)) {
      url = new URL(baseUrl.split(EVENT_ID_PLACEHOLDER).join(encodeURIComponent(eventCode)))
    } else {
      url = new URL(baseUrl)
      url.searchParams.set('event_id', eventCode)
    }
    const init: { signal: AbortSignal; headers?: Record<string, string> } = { signal: AbortSignal.timeout(TIMEOUT_MS) }
    if (apiKey) init.headers = { 'x-api-key': apiKey }
    const response = await fetchImpl(url, init)
    const text = await response.text().catch(() => '')
    let body: any = null
    try { body = JSON.parse(text) } catch { /* not JSON: kept as text */ }
    // 200 with success:false is the provider's normal "No score available" (not started, finished, no coverage);
    // the key-based API says the same with live:false or an empty score.
    const verdict = !response.ok || !body || typeof body !== 'object'
      ? 'ERROR'
      : body.success === false || scorecardScore(body) === null ? 'NO DATA' : 'DATA RECEIVED'
    return { url, verdict, status: response.status, text, body }
  } catch (error) {
    return { url, verdict: 'REQUEST FAILED', status: null, text: error instanceof Error ? error.message : 'request failed', body: null }
  }
}

/** Returns the provider's scorecard JSON for a Betfair event id, or null when it is unavailable. */
export function createScorecardFetcher(source: ScorecardSource) {
  const fetchImpl = source.fetchImpl ?? curlLikeFetch
  const now = source.now ?? Date.now
  const warn = source.warn ?? ((message: string) => console.warn(message))
  const cache = new Map<string, { at: number; value: Promise<unknown | null> }>()
  let lastWarnAt = -Infinity

  const report = (message: string) => {
    // A rejected IP or a provider outage would otherwise repeat on every poll.
    if (now() - lastWarnAt < WARN_EVERY_MS) return
    lastWarnAt = now()
    warn(`Scorecard provider: ${message}`)
  }

  async function load(eventCode: string): Promise<unknown | null> {
    try {
      if (!(await source.eventExists(eventCode))) return null
    } catch (error) {
      report(error instanceof Error ? error.message : 'request failed')
      return null
    }

    const { url, verdict, status, text, body } = await probeScorecard(source.baseUrl, eventCode, fetchImpl, source.apiKey ?? null)
    if (verdict === 'REQUEST FAILED' || url === null || status === null) {
      report(text)
      return null
    }
    if (verdict === 'ERROR') {
      const reason = body?.error ?? body?.message
      report(`HTTP ${status}${reason ? ` - ${String(reason).slice(0, 120)}` : ''}`)
      return null
    }
    if (verdict === 'NO DATA') return null
    return scorecardScore(body)
  }

  return function getScorecard(eventCode: string): Promise<unknown | null> {
    const code = String(eventCode ?? '').trim()
    if (!BETFAIR_EVENT_ID.test(code)) return Promise.resolve(null)
    const at = now()
    for (const [key, entry] of cache) if (at - entry.at >= CACHE_MS) cache.delete(key)
    const cached = cache.get(code)
    if (cached) return cached.value
    // Concurrent viewers share the one in-flight request.
    const value = load(code)
    cache.set(code, { at, value })
    return value
  }
}
