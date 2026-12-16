import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { pgaLogBody, pgaLogHeaders, pgaTrace, pgaTraceFromEnv, pgaTraceId } from './pgaLog.js'

/**
 * PGA (Power Game Aggregator) Operator API v1, seamless wallet: the parts both sides of GW need.
 * user-backend uses it for /launch and to verify the wallet callbacks; the catalogue seed uses it
 * for /providers and /games.
 *
 * Guide §2.2: every request carries X-Agg-Key (the site key id, st_...), X-Agg-Timestamp (Unix
 * milliseconds) and X-Agg-Signature = lowercase hex HMAC_SHA256(secret, timestamp + "." + rawBody).
 * The same key signs both directions. §1.3: every endpoint is POST + JSON, every business answer
 * is HTTP 200 with a string `code` ("OK" or an error name), and a non-200 or a timeout means
 * "outcome unknown". §1.4: amounts are decimal strings, never floating point.
 */

export const PGA_PROVIDER_KEY = 'pgacasino'
export const PGA_PROVIDER_NAME = 'PGA'
/** §2.3 rule 2: a timestamp more than 300 s away from our clock is refused. */
export const PGA_SIGNATURE_WINDOW_MS = 300_000

export function pgaSign(secret: string, timestamp: string, rawBody: string | Buffer): string {
  return createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex')
}

/** Constant-time string equality that does not leak the length (both sides hashed first). */
function sameString(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest()
  const hb = createHash('sha256').update(b, 'utf8').digest()
  return timingSafeEqual(ha, hb) && a.length === b.length
}

export type PgaSignatureFailure = 'missing_headers' | 'wrong_key' | 'bad_timestamp' | 'stale_timestamp' | 'bad_signature'

/**
 * §2.3: verify against the raw bytes received, before parsing; refuse a timestamp outside ±300 s;
 * compare in constant time. Also checks X-Agg-Key is our own site key, so a call signed for
 * another site's key is refused. Returns null when the request is genuine.
 */
export function checkPgaSignature(args: {
  secret: string
  keyId: string
  headerKey: string | undefined
  headerTimestamp: string | undefined
  headerSignature: string | undefined
  rawBody: Buffer | string
  now?: number
}): PgaSignatureFailure | null {
  const key = args.headerKey?.trim()
  const ts = args.headerTimestamp?.trim()
  const sig = args.headerSignature?.trim().toLowerCase()
  if (!key || !ts || !sig) return 'missing_headers'
  if (!sameString(key, args.keyId)) return 'wrong_key'
  if (!/^\d{10,16}$/.test(ts)) return 'bad_timestamp'
  const now = args.now ?? Date.now()
  if (Math.abs(now - Number(ts)) > PGA_SIGNATURE_WINDOW_MS) return 'stale_timestamp'
  if (!/^[0-9a-f]{64}$/.test(sig)) return 'bad_signature'
  const expected = pgaSign(args.secret, ts, args.rawBody)
  return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sig, 'utf8')) ? null : 'bad_signature'
}

/* ── money: decimal strings <-> integer minor units (2 decimals, INR and every 2-decimal currency) ── */

const DECIMAL = /^(\d{1,13})(?:\.(\d{1,8}))?$/

/**
 * "10.25" -> 1025. Null for anything that is not a plain non-negative decimal, or that carries a
 * non-zero digit past the second decimal place (GW books money in numeric(18,2): rounding a
 * provider's amount would put the two ledgers apart). Trailing zeros are fine ("1.500").
 */
export function pgaAmountToCents(value: unknown): number | null {
  let text: string
  if (typeof value === 'string') text = value.trim()
  else if (typeof value === 'number' && Number.isFinite(value) && value >= 0) text = String(value)
  else return null
  const m = DECIMAL.exec(text)
  if (!m) return null
  const whole = m[1]
  const frac = m[2] ?? ''
  if (/[1-9]/.test(frac.slice(2))) return null
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2))
  return Number.isSafeInteger(cents) ? cents : null
}

/**
 * A signed decimal amount (a §3.4 ROLLBACK row's amount is the net balance change and may be
 * negative) as integer minor units, or null.
 */
export function pgaSignedAmountToCents(value: unknown): number | null {
  if (typeof value === 'string' && value.trim().startsWith('-')) {
    const cents = pgaAmountToCents(value.trim().slice(1))
    return cents == null ? null : -cents
  }
  if (typeof value === 'number' && value < 0) {
    const cents = pgaAmountToCents(-value)
    return cents == null ? null : -cents
  }
  return pgaAmountToCents(value)
}

/** 1025 -> "10.25", -5 -> "-0.05", 0 -> "0.00". */
export function centsToPgaAmount(cents: number): string {
  const n = Math.round(cents)
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** A GW balance (numeric string or number, 2 decimals) as integer minor units. */
export function moneyToCents(value: string | number | null | undefined): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

export function centsToMoney(cents: number): number {
  return Math.round(cents) / 100
}

/* ── outbound client ── */

export interface PgaApiConfig {
  /** e.g. https://operator.example.com/v1 (no trailing slash needed). */
  baseUrl: string
  keyId: string
  secret: string
  siteId: string
  /**
   * Print every request and its answer to the terminal (pgaLog.ts; the secret is never printed).
   * user-backend sets it from PGA_LOG (on unless switched off). Left unset, as the scripts do, it
   * follows PGA_LOG and stays off without it.
   */
  trace?: boolean
}

export type PgaCallResult =
  /** HTTP 200 with a JSON object: `code` is "OK" or a business error name (§8). */
  | { kind: 'answer'; status: 200; body: Record<string, unknown> & { code: string } }
  /** Anything else: a non-200, an unreadable body, a timeout or a network failure ("outcome unknown"). */
  | { kind: 'failure'; status: number | null; error: string }

/**
 * POST one signed request. The body always carries our siteId (§3: optional, but sending it makes
 * a key configured on the wrong site fail loudly). Never throws.
 */
export async function pgaPost(
  config: PgaApiConfig,
  path: string,
  body: Record<string, unknown>,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<PgaCallResult> {
  const raw = JSON.stringify({ siteId: config.siteId, ...body })
  const ts = String(Date.now())
  const url = `${config.baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
  const fetchImpl = options.fetchImpl ?? fetch
  const signature = pgaSign(config.secret, ts, raw)
  const trace = config.trace ?? pgaTraceFromEnv(process.env.PGA_LOG, false)
  const traceId = trace ? pgaTraceId() : ''
  const started = Date.now()
  if (trace) {
    pgaTrace('OUT', 'request', { id: traceId, method: 'POST', url, headers: pgaLogHeaders({ key: config.keyId, timestamp: ts, signature }), body: pgaLogBody(raw) })
  }
  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'X-Agg-Key': config.keyId,
        'X-Agg-Timestamp': ts,
        'X-Agg-Signature': signature,
      },
      body: raw,
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    })
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    const error = name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : err instanceof Error ? err.message : String(err)
    if (trace) pgaTrace('OUT', 'response', { id: traceId, url, ms: Date.now() - started, error })
    return { kind: 'failure', status: null, error }
  }
  const text = await response.text().catch(() => '')
  if (trace) pgaTrace('OUT', 'response', { id: traceId, url, status: response.status, ms: Date.now() - started, body: pgaLogBody(text) })
  if (response.status !== 200) {
    return { kind: 'failure', status: response.status, error: `HTTP ${response.status}: ${text.slice(0, 200)}` }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: 'failure', status: 200, error: `unreadable body: ${text.slice(0, 200)}` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof (parsed as { code?: unknown }).code !== 'string') {
    return { kind: 'failure', status: 200, error: `no code in body: ${text.slice(0, 200)}` }
  }
  return { kind: 'answer', status: 200, body: parsed as Record<string, unknown> & { code: string } }
}

/** §3: `limit` defaults to 100, maximum 1000. */
export const PGA_PAGE_LIMIT_MAX = 1000

/**
 * Walk a paginated list endpoint (§3: `{ cursor?, limit? }` in, `{ rows, nextCursor }` out) to the
 * end. The filters stay byte-identical across pages, as §3 requires. RATE_LIMITED is retried after a
 * back-off; any other non-OK answer or failure throws.
 */
export async function pgaListAll(
  config: PgaApiConfig,
  path: string,
  filters: Record<string, unknown> = {},
  options: { limit?: number; maxPages?: number; onPage?: (page: number, rows: number) => void; fetchImpl?: typeof fetch } = {}
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  const maxPages = options.maxPages ?? 200
  for (let page = 0; ; page++) {
    if (page >= maxPages) throw new Error(`PGA ${path}: more than ${maxPages} pages; stopping`)
    let result: PgaCallResult | null = null
    for (let attempt = 0; attempt < 4; attempt++) {
      result = await pgaPost(config, path, { ...filters, limit: options.limit ?? PGA_PAGE_LIMIT_MAX, ...(cursor ? { cursor } : {}) }, { fetchImpl: options.fetchImpl, timeoutMs: 30_000 })
      const retry = result.kind === 'failure' || result.body.code === 'RATE_LIMITED'
      if (!retry || attempt === 3) break
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
    }
    if (!result || result.kind === 'failure') throw new Error(`PGA ${path} failed: ${result?.kind === 'failure' ? result.error : 'no answer'}`)
    if (result.body.code !== 'OK') {
      const extra = typeof result.body.ip === 'string' ? ` (source IP seen by PGA: ${result.body.ip})` : ''
      throw new Error(`PGA ${path} answered ${result.body.code}${extra}, traceId ${String(result.body.traceId ?? '-')}`)
    }
    const pageRows = Array.isArray(result.body.rows)
      ? result.body.rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r))
      : []
    rows.push(...pageRows)
    options.onPage?.(page + 1, pageRows.length)
    const next: unknown = result.body.nextCursor
    if (typeof next !== 'string' || next === '') return rows
    if (seen.has(next)) throw new Error(`PGA ${path} returned the same cursor twice; stopping`)
    seen.add(next)
    cursor = next
  }
}

/* ── sessions and players (§3.7, §3.9) ── */

export type PgaPlayerStatus = 'ACTIVE' | 'BLOCKED'

/**
 * What a session or player call came to:
 *  - done: PGA answered OK;
 *  - absent: nothing to act on (an unknown or demo session; a player who never launched a game);
 *  - refused: another business code (in `code`);
 *  - failed: no answer we could read (outcome unknown; the call is idempotent, so it can be repeated).
 */
export type PgaControlResult =
  | { outcome: 'done'; code: 'OK'; terminatedSessions?: number }
  | { outcome: 'absent' | 'refused'; code: string; traceId?: string }
  | { outcome: 'failed'; error: string }

function controlResult(result: PgaCallResult, absentCodes: string[]): PgaControlResult {
  if (result.kind === 'failure') return { outcome: 'failed', error: result.error }
  const code = result.body.code
  if (code === 'OK') {
    const n = Number(result.body.terminatedSessions)
    return Number.isFinite(n) ? { outcome: 'done', code: 'OK', terminatedSessions: n } : { outcome: 'done', code: 'OK' }
  }
  const traceId = typeof result.body.traceId === 'string' ? result.body.traceId : undefined
  return { outcome: absentCodes.includes(code) ? 'absent' : 'refused', code, ...(traceId ? { traceId } : {}) }
}

/**
 * §3.7 end one game session (a logout): new bets on it are refused by PGA; late payouts and
 * rollbacks still reach the wallet. Idempotent: an ended session answers OK again.
 */
export async function pgaTerminateSession(
  config: PgaApiConfig,
  sessionId: string,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<PgaControlResult> {
  const result = await pgaPost(config, `sessions/${encodeURIComponent(sessionId)}/terminate`, {}, { timeoutMs: options.timeoutMs ?? 10_000, fetchImpl: options.fetchImpl })
  return controlResult(result, ['NOT_FOUND', 'SESSION_EXPIRED', 'TRANSACTION_NOT_FOUND'])
}

/**
 * §3.9 block or unblock a player at PGA. BLOCKED refuses their launches (PLAYER_BLOCKED) and ends
 * every session in progress (late payouts and rollbacks still arrive); ACTIVE restores them.
 * Idempotent. A player who never launched a game has no PGA profile yet (PLAYER_NOT_FOUND).
 */
export async function pgaSetPlayerStatus(
  config: PgaApiConfig,
  playerId: string,
  status: PgaPlayerStatus,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<PgaControlResult> {
  const result = await pgaPost(config, 'players/status', { playerId, status }, { timeoutMs: options.timeoutMs ?? 10_000, fetchImpl: options.fetchImpl })
  return controlResult(result, ['PLAYER_NOT_FOUND'])
}
