import { getQtechCasinoEnv } from '../env.js'

/**
 * Outbound client for the QT Platform operator API (QT Common Wallet manual v2.50, chapter 4):
 * a password-grant access token and the game launch URL.
 *
 * Secrets never reach a log line: the token request carries the password in its query string,
 * so neither its URL nor the token itself is logged.
 */

const LOG_PREFIX = '[QtechApiClient]'

/** Refresh this long before the computed expiry so a call never starts on a token about to die. */
export const QTECH_TOKEN_SAFETY_MARGIN_MS = 5 * 60 * 1000
/** QT reads with 3s connect / 5s read; our outbound calls get 8s in total. */
export const QTECH_REQUEST_TIMEOUT_MS = 8_000
/** QT's documented default (21600000 ms = 6h). Also the most we ever cache a token for. */
export const QTECH_MAX_TOKEN_LIFETIME_MS = 6 * 60 * 60 * 1000
/** At or above this, expires_in can only be milliseconds; below it, only seconds. */
const MS_UNIT_THRESHOLD = 86_400

/**
 * How long a token may be cached. QT documents `expires_in` in MILLISECONDS and as an IDLE
 * timeout (reset on every use). An absolute deadline is the safe reading of a sliding one.
 * 21600000 read as seconds would be 250 days and 21600 read as milliseconds 21 seconds, so the
 * unit is decided by size; the result is capped at 6 hours whatever QT sends.
 */
export function qtechTokenLifetimeMs(expiresIn: unknown): number {
  const n = Number(expiresIn)
  if (!Number.isFinite(n) || n <= 0) return QTECH_MAX_TOKEN_LIFETIME_MS
  const ms = n >= MS_UNIT_THRESHOLD ? n : n * 1000
  return Math.min(ms, QTECH_MAX_TOKEN_LIFETIME_MS)
}

export interface QtechApiConfig {
  baseUrl: string
  username: string
  password: string
}

export interface QtechLaunchUrlParams {
  gameId: string
  playerId: string
  currency: string
  country: string
  lang: string
  mode: 'real' | 'demo'
  device: 'mobile' | 'desktop'
  returnUrl: string
  walletSessionId: string
  displayName?: string
  ipAddress?: string
  tableId?: string
  /** Caps the player's win on QT's side for this session (manual 5.1). Sent only when > 0. */
  maxWinAmount?: number
}

export interface QtechApiClientDeps {
  getConfig: () => QtechApiConfig | null
  fetch?: typeof fetch
  now?: () => number
  timeoutMs?: number
}

export interface QtechApiClient {
  getAccessToken(): Promise<string>
  getGameLaunchUrl(params: QtechLaunchUrlParams): Promise<string>
  /** Forget the cached token (tests, credential rotation). */
  reset(): void
}

/** The JSON body of a launch-url request, exported for tests. */
export function qtechLaunchUrlBody(params: QtechLaunchUrlParams): Record<string, unknown> {
  const body: Record<string, unknown> = {
    playerId: params.playerId,
    currency: params.currency,
    country: params.country,
    lang: params.lang,
    mode: params.mode,
    device: params.device,
    returnUrl: params.returnUrl,
    walletSessionId: params.walletSessionId,
  }
  if (params.displayName) body.displayName = params.displayName
  if (params.ipAddress) body.ipAddress = params.ipAddress
  if (params.tableId) body.tableId = params.tableId
  if (params.maxWinAmount != null && Number.isFinite(params.maxWinAmount) && params.maxWinAmount > 0) {
    body.maxWinAmount = params.maxWinAmount
  }
  return body
}

export function createQtechApiClient(deps: QtechApiClientDeps): QtechApiClient {
  const doFetch = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const now = deps.now ?? (() => Date.now())
  const timeoutMs = deps.timeoutMs ?? QTECH_REQUEST_TIMEOUT_MS

  let cachedToken: string | null = null
  let cachedTokenExpiresAt = 0
  /** One token request at a time: concurrent callers wait for the same promise. */
  let pendingToken: Promise<string> | null = null

  function config(): QtechApiConfig {
    const cfg = deps.getConfig()
    if (!cfg) throw new Error('QTech casino is not configured')
    return cfg
  }

  async function timedFetch(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await doFetch(url, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  async function fetchNewToken(): Promise<string> {
    const cfg = config()
    const search = new URLSearchParams({
      grant_type: 'password',
      response_type: 'token',
      username: cfg.username,
      password: cfg.password,
    })
    const res = await timedFetch(`${cfg.baseUrl.replace(/\/+$/, '')}/v1/auth/token?${search.toString()}`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      console.error(`${LOG_PREFIX} auth token failed`, { status: res.status, body: body.slice(0, 500) })
      throw new Error(`QT auth failed: ${res.status}`)
    }
    const data = (await res.json()) as { access_token?: unknown; expires_in?: unknown }
    if (typeof data.access_token !== 'string' || !data.access_token) {
      throw new Error('QT auth returned no access token')
    }
    const lifetimeMs = qtechTokenLifetimeMs(data.expires_in)
    cachedToken = data.access_token
    cachedTokenExpiresAt = now() + Math.max(lifetimeMs - QTECH_TOKEN_SAFETY_MARGIN_MS, 0)
    console.log(`${LOG_PREFIX} token obtained`, { expiresInRaw: data.expires_in, cachedForMs: lifetimeMs })
    return data.access_token
  }

  async function getAccessToken(): Promise<string> {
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
   * An authorised call. A 401 means the token expired (manual 4.1): it is dropped and the call
   * is retried exactly once with a new one. A second 401 is a credentials problem, not a session
   * one, and is thrown rather than retried.
   */
  async function authedJson<T>(label: string, url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<T> {
    let token = await getAccessToken()
    for (let attempt = 1; attempt <= 2; attempt++) {
      const res = await timedFetch(url, {
        method: init.method,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
        ...(init.body !== undefined ? { body: init.body } : {}),
      })
      if (res.ok) return (await res.json()) as T
      const body = await res.text().catch(() => '')
      if (res.status === 401) {
        invalidate(token)
        if (attempt === 1) {
          console.warn(`${LOG_PREFIX} ${label} 401, re-authenticating and retrying once`)
          token = await getAccessToken()
          continue
        }
      }
      console.error(`${LOG_PREFIX} ${label} failed`, { status: res.status, body: body.slice(0, 500) })
      throw new Error(`QT ${label} failed: ${res.status}`)
    }
    throw new Error(`QT ${label} failed`)
  }

  async function getGameLaunchUrl(params: QtechLaunchUrlParams): Promise<string> {
    const cfg = config()
    const url = `${cfg.baseUrl.replace(/\/+$/, '')}/v1/games/${encodeURIComponent(params.gameId)}/launch-url`
    const data = await authedJson<{ url?: unknown }>('launch-url', url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(qtechLaunchUrlBody(params)),
    })
    if (typeof data.url !== 'string' || !data.url) throw new Error('QT launch-url returned no url')
    return data.url
  }

  return {
    getAccessToken,
    getGameLaunchUrl,
    reset() {
      cachedToken = null
      cachedTokenExpiresAt = 0
      pendingToken = null
    },
  }
}

/** The process-wide client: one token cache shared by every launch. */
const defaultClient = createQtechApiClient({
  getConfig: () => {
    const env = getQtechCasinoEnv()
    return env ? { baseUrl: env.QT_API_BASE_URL, username: env.QT_USERNAME, password: env.QT_PASSWORD } : null
  },
})

export function getQtechAccessToken(): Promise<string> {
  return defaultClient.getAccessToken()
}

export function getQtechGameLaunchUrl(params: QtechLaunchUrlParams): Promise<string> {
  return defaultClient.getGameLaunchUrl(params)
}
