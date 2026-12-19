/**
 * Outbound client for the QT Platform reporting API (QT Common Wallet manual v2.50, chapters 6 and
 * 8.4–8.7): a player's game rounds, one round's details, game transactions, NGR per player and the
 * player's game-history page.
 *
 * Token handling is the same as user-backend's launch client (config/casino/qtechApiClient.ts): one
 * password-grant token cached until shortly before it expires, one token request at a time, and one
 * retry when QT answers 401. That client is on the launch path and is deliberately not shared.
 *
 * Nothing secret reaches a log line or an error message: the token request carries the password in
 * its query string, so neither a URL nor a response body is ever logged or thrown. A refused report
 * call keeps only QT's error code (QTECH_CODE: capitals, digits and underscores), so the log says why.
 */

const LOG_PREFIX = '[QtechReporting]'

/** Refresh this long before the computed expiry so a call never starts on a token about to die. */
const TOKEN_SAFETY_MARGIN_MS = 5 * 60 * 1000
/** An admin screen waits on these calls, so they give up early. */
export const QTECH_REPORT_TIMEOUT_MS = 8_000
/** QT's documented default (21600000 ms = 6h). Also the most a token is ever cached for. */
const MAX_TOKEN_LIFETIME_MS = 6 * 60 * 60 * 1000
/** At or above this, expires_in can only be milliseconds; below it, only seconds. */
const MS_UNIT_THRESHOLD = 86_400

/** How long a token may be cached: QT documents `expires_in` in milliseconds, but the unit is decided by size. */
export function qtechTokenLifetimeMs(expiresIn: unknown): number {
  const n = Number(expiresIn)
  if (!Number.isFinite(n) || n <= 0) return MAX_TOKEN_LIFETIME_MS
  const ms = n >= MS_UNIT_THRESHOLD ? n : n * 1000
  return Math.min(ms, MAX_TOKEN_LIFETIME_MS)
}

export type QtechReportingErrorKind = 'not_configured' | 'auth' | 'validation' | 'unavailable' | 'timeout'

/** A failed QT call. `kind` is all a caller needs; the message is safe to log. `qtCode` is QT's own error code. */
export class QtechReportingError extends Error {
  constructor(readonly kind: QtechReportingErrorKind, message: string, readonly status?: number, readonly qtCode?: string) {
    super(message)
    this.name = 'QtechReportingError'
  }
}

/** QT's error code from a refusal body: `errorcode` (what QT sends) or `code` (the manual's spelling). */
const QTECH_CODE = /^[A-Z0-9_]{1,64}$/
async function qtErrorCode(res: Response): Promise<string | undefined> {
  const data = (await res.json().catch(() => null)) as { errorcode?: unknown; code?: unknown } | null
  const code = data && typeof data === 'object' ? data.errorcode ?? data.code : undefined
  return typeof code === 'string' && QTECH_CODE.test(code) ? code : undefined
}

export interface QtechReportingConfig {
  baseUrl: string
  username: string
  password: string
}

export interface QtechReportingDeps {
  getConfig: () => QtechReportingConfig | null
  fetch?: typeof fetch
  now?: () => number
  timeoutMs?: number
}

/** A search page. `from` / `to` are "YYYY-MM-DDThh:mm:ss" read in `timeZone` (QT's default is Asia/Shanghai). */
export interface QtechPageQuery {
  playerId: string
  from: string
  to: string
  size: number
  cursor?: string | null
  timeZone: string
}

/**
 * The history page's request. No `timeZone`: it is optional, and QT answers 400 TIME_ZONE_NOT_SUPPORTED to
 * "Asia/Kolkata" (asiasport, 2026-12-19), so sending the whitelabel's zone broke the page.
 */
export interface QtechServiceUrlParams {
  playerId: string
  currency: string
  country: string
  lang: string
}

export interface QtechReportingClient {
  gameRounds(query: QtechPageQuery): Promise<unknown>
  /** Null when QT has no round with that id. */
  gameRoundDetails(args: { roundId: string; timeZone: string }): Promise<unknown | null>
  gameTransactions(query: QtechPageQuery): Promise<unknown>
  ngrPlayer(args: { playerId: string; from: string; to: string; timeZone: string }): Promise<unknown>
  playerServiceUrl(params: QtechServiceUrlParams): Promise<string>
  /** Forget the cached token (tests, credential rotation). */
  reset(): void
}

type AuthedInit = { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string }

export function createQtechReportingClient(deps: QtechReportingDeps): QtechReportingClient {
  const doFetch = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const now = deps.now ?? (() => Date.now())
  const timeoutMs = deps.timeoutMs ?? QTECH_REPORT_TIMEOUT_MS

  let cachedToken: string | null = null
  let cachedTokenExpiresAt = 0
  let pendingToken: Promise<string> | null = null

  function baseUrl(): string {
    const cfg = deps.getConfig()
    if (!cfg) throw new QtechReportingError('not_configured', 'QTech is not configured')
    return cfg.baseUrl.replace(/\/+$/, '')
  }

  async function timedFetch(label: string, url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await doFetch(url, { ...init, signal: controller.signal })
    } catch (err) {
      if (controller.signal.aborted) throw new QtechReportingError('timeout', `QT ${label} timed out`)
      const cause = err instanceof Error ? err.name : 'error'
      console.error(`${LOG_PREFIX} ${label} could not reach QT`, { cause })
      throw new QtechReportingError('unavailable', `QT ${label} could not be reached`)
    } finally {
      clearTimeout(timer)
    }
  }

  async function fetchNewToken(): Promise<string> {
    const cfg = deps.getConfig()
    if (!cfg) throw new QtechReportingError('not_configured', 'QTech is not configured')
    const search = new URLSearchParams({ grant_type: 'password', response_type: 'token', username: cfg.username, password: cfg.password })
    const res = await timedFetch('auth', `${baseUrl()}/v1/auth/token?${search.toString()}`, { method: 'POST', headers: { Accept: 'application/json' } })
    if (!res.ok) {
      console.error(`${LOG_PREFIX} auth failed`, { status: res.status })
      throw new QtechReportingError(res.status >= 500 ? 'unavailable' : 'auth', `QT auth failed: ${res.status}`, res.status)
    }
    const data = (await res.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null
    if (typeof data?.access_token !== 'string' || !data.access_token) {
      throw new QtechReportingError('auth', 'QT auth returned no access token')
    }
    cachedToken = data.access_token
    cachedTokenExpiresAt = now() + Math.max(qtechTokenLifetimeMs(data.expires_in) - TOKEN_SAFETY_MARGIN_MS, 0)
    return data.access_token
  }

  async function accessToken(): Promise<string> {
    if (cachedToken && now() < cachedTokenExpiresAt) return cachedToken
    if (pendingToken) return pendingToken
    pendingToken = fetchNewToken()
    try {
      return await pendingToken
    } finally {
      pendingToken = null
    }
  }

  /** Drop the cached token, but only if it is still the one that failed (a newer one stays). */
  function invalidate(failedToken: string): void {
    if (cachedToken === failedToken) {
      cachedToken = null
      cachedTokenExpiresAt = 0
    }
  }

  /**
   * An authorised call. A 401 means the token expired: it is dropped and the call is retried exactly
   * once with a new one. `notFoundAsNull` turns a 404 into null (round details of an unknown round).
   */
  async function authed<T>(label: string, path: string, init: AuthedInit, notFoundAsNull = false): Promise<T | null> {
    const url = `${baseUrl()}${path}`
    let token = await accessToken()
    for (let attempt = 1; attempt <= 2; attempt++) {
      const res = await timedFetch(label, url, {
        method: init.method,
        headers: { Accept: 'application/json', ...init.headers, Authorization: `Bearer ${token}` },
        ...(init.body !== undefined ? { body: init.body } : {}),
      })
      if (res.ok) {
        const data = (await res.json().catch(() => undefined)) as T | undefined
        if (data === undefined) throw new QtechReportingError('unavailable', `QT ${label} sent an unreadable answer`, res.status)
        return data
      }
      if (res.status === 401) {
        invalidate(token)
        if (attempt === 1) {
          token = await accessToken()
          continue
        }
        console.error(`${LOG_PREFIX} ${label} refused the new token`)
        throw new QtechReportingError('auth', `QT ${label} failed: 401`, 401)
      }
      if (res.status === 404 && notFoundAsNull) return null
      const qtCode = await qtErrorCode(res)
      console.error(`${LOG_PREFIX} ${label} failed`, { status: res.status, qtCode })
      const kind: QtechReportingErrorKind = res.status === 422 || res.status === 400 ? 'validation' : 'unavailable'
      throw new QtechReportingError(kind, `QT ${label} failed: ${res.status}${qtCode ? ` ${qtCode}` : ''}`, res.status, qtCode)
    }
    throw new QtechReportingError('unavailable', `QT ${label} failed`)
  }

  function search(params: Record<string, string | number | null | undefined>): string {
    const out = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value != null && value !== '') out.set(key, String(value))
    }
    return out.toString()
  }

  const pageSearch = (q: QtechPageQuery) => search({ playerId: q.playerId, from: q.from, to: q.to, size: q.size, cursor: q.cursor })
  const zone = (timeZone: string) => ({ 'Time-Zone': timeZone })

  return {
    async gameRounds(q) {
      return authed<unknown>('game-rounds', `/v1/game-rounds?${pageSearch(q)}`, { method: 'GET', headers: zone(q.timeZone) })
    },
    async gameRoundDetails({ roundId, timeZone }) {
      return authed<unknown>('game-round-details', `/v1/game-rounds/${encodeURIComponent(roundId)}`, { method: 'GET', headers: zone(timeZone) }, true)
    },
    async gameTransactions(q) {
      return authed<unknown>('game-transactions', `/v1/game-transactions?${pageSearch(q)}`, { method: 'GET', headers: zone(q.timeZone) })
    },
    async ngrPlayer({ playerId, from, to, timeZone }) {
      return authed<unknown>('ngr-player', `/v1/ngr-player?${search({ playerId, from, to, embed: 'items' })}`, { method: 'GET', headers: zone(timeZone) })
    },
    async playerServiceUrl({ playerId, currency, country, lang }) {
      const data = await authed<{ url?: unknown }>('service-url', `/v1/players/${encodeURIComponent(playerId)}/service-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currency, country, lang }),
      })
      if (typeof data?.url !== 'string' || !data.url) throw new QtechReportingError('unavailable', 'QT service-url returned no url')
      return data.url
    },
    reset() {
      cachedToken = null
      cachedTokenExpiresAt = 0
      pendingToken = null
    },
  }
}

/** The QT operator account of this deployment, or null when it is not set up. */
export function qtechReportingConfigFromEnv(env: NodeJS.ProcessEnv = process.env): QtechReportingConfig | null {
  const baseUrl = env.QT_API_BASE_URL?.trim()
  const username = env.QT_USERNAME?.trim()
  const password = env.QT_PASSWORD
  return baseUrl && username && password ? { baseUrl, username, password } : null
}

/** The process-wide client: one token cache shared by every report. */
export const qtechReportingClient: QtechReportingClient = createQtechReportingClient({ getConfig: () => qtechReportingConfigFromEnv() })
