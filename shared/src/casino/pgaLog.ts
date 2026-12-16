import { randomBytes } from 'node:crypto'

/**
 * PGA request / response trace for the server terminal (owner 2026-12-07: "request and response ko log
 * karna hai taki server terminal me check kar saku"). One line per message, the fields as JSON after a
 * fixed tag, so `pm2 logs asia-user-api | grep "\[PGA"` shows the whole exchange:
 *
 *   [PGA OUT] request    what GW sent PGA (/launch, /players/status, /sessions/<id>/terminate, lists)
 *   [PGA OUT] response   what PGA answered, or why there was no answer
 *   [PGA IN] request     a wallet callback PGA sent GW (/primeclub/balance, /transaction, /rollback)
 *   [PGA IN] response    what GW answered
 *
 * A request and its response carry the same `id`.
 *
 * The key secret never reaches this file. What does reach it is cut for safety and for size:
 *   - the key id and the signature are shortened (a whole signature could be replayed inside PGA's
 *     300 s window);
 *   - a URL's query values, fragment and long path parts are shortened (a game URL carries the
 *     player's session token: anyone who can read the log could open that player's game);
 *   - fields named like a credential (secret, password, token, signature, authorization) are shortened;
 *   - long strings and long lists are cut, and the whole line has a size cap.
 *
 * Switch: PGA_LOG. user-backend traces unless PGA_LOG is 0 / off / false / no; the shared scripts
 * (seed, reconcile, pga:player) trace only when PGA_LOG is 1 / on / true / yes, so `--json` output stays clean.
 */

const OFF = new Set(['0', 'off', 'false', 'no'])
const ON = new Set(['1', 'on', 'true', 'yes'])

/** Read a PGA_LOG value; anything else (unset, empty, a typo) gives `fallback`. */
export function pgaTraceFromEnv(value: string | null | undefined, fallback: boolean): boolean {
  const flag = (value ?? '').trim().toLowerCase()
  if (OFF.has(flag)) return false
  if (ON.has(flag)) return true
  return fallback
}

/** Pairs a request line with its response line. */
export function pgaTraceId(): string {
  return randomBytes(4).toString('hex')
}

const MAX_STRING = 600
const MAX_LIST = 5
const MAX_DEPTH = 8
/** One log line; a wallet callback is a few hundred bytes, so this only ever cuts lists and junk. */
export const PGA_LOG_MAX_LINE = 6000
/** A request whose signature was refused may be anybody's: it gets a short line. */
export const PGA_LOG_MAX_UNSIGNED_LINE = 700

const CREDENTIAL_KEY = /secret|password|passwd|token|signature|authorization|api[-_]?key/i

/** "st_abcdefgh1234" -> "st_a***(15)": enough to tell two values apart, not enough to use one. */
export function pgaLogShort(value: string | null | undefined): string | undefined {
  if (value == null) return undefined
  const text = String(value)
  // Already shortened (the headers are shortened before the line is built): keep the first length.
  if (/^(?:.{4})?\*\*\*(?:\(\d+\))?$/.test(text)) return text
  return text.length <= 8 ? '***' : `${text.slice(0, 4)}***(${text.length})`
}

/** The three PGA headers as they may be printed: the timestamp whole, the key id and signature shortened. */
export function pgaLogHeaders(headers: { key?: string | null; timestamp?: string | null; signature?: string | null }): Record<string, string | undefined> {
  return {
    'x-agg-key': pgaLogShort(headers.key),
    'x-agg-timestamp': headers.timestamp ?? undefined,
    'x-agg-signature': pgaLogShort(headers.signature),
  }
}

/** A URL with whatever may be a session token shortened: query values, the fragment, long path parts. */
export function pgaLogUrl(text: string): string {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return text
  }
  const path = url.pathname.split('/').map((part) => (part.length >= 32 ? pgaLogShort(part)! : part)).join('/')
  const query = [...url.searchParams].map(([key, value]) => `${key}=${value.length > 12 ? pgaLogShort(value) : value}`).join('&')
  return `${url.origin}${path}${query ? `?${query}` : ''}${url.hash.length > 1 ? '#***' : ''}`
}

function cut(text: string): string {
  return text.length > MAX_STRING ? `${text.slice(0, MAX_STRING)}...(+${text.length - MAX_STRING} chars)` : text
}

/** A copy of `value` that is safe and short enough to print (see the rules at the top of this file). */
export function pgaLogValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return cut(/^https?:\/\//i.test(value) ? pgaLogUrl(value) : value)
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()
  if (Buffer.isBuffer(value)) return `<${value.length} bytes>`
  if (value instanceof Error) return value.message
  if (typeof value !== 'object') return String(value)
  if (depth >= MAX_DEPTH) return '[...]'
  if (Array.isArray(value)) {
    const shown = value.slice(0, MAX_LIST).map((item) => pgaLogValue(item, depth + 1))
    return value.length > MAX_LIST ? [...shown, `...(+${value.length - MAX_LIST} more)`] : shown
  }
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined) continue
    out[key] = CREDENTIAL_KEY.test(key) && (typeof item === 'string' || typeof item === 'number') ? pgaLogShort(String(item)) : pgaLogValue(item, depth + 1)
  }
  return out
}

/** A body as it arrived: parsed when it is JSON (so it prints as fields), else as text. */
export function pgaLogBody(raw: Buffer | string | null | undefined): unknown {
  if (raw == null) return null
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw
  if (text === '') return ''
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export type PgaTraceDirection = 'OUT' | 'IN'
export type PgaTraceKind = 'request' | 'response'

/** The line pgaTrace prints (exported for the tests). */
export function pgaTraceLine(direction: PgaTraceDirection, kind: PgaTraceKind, fields: Record<string, unknown>, maxLine = PGA_LOG_MAX_LINE): string {
  let json: string
  try {
    json = JSON.stringify(pgaLogValue(fields))
  } catch {
    json = '"<unprintable>"'
  }
  if (json.length > maxLine) json = `${json.slice(0, maxLine)}...(+${json.length - maxLine} chars)`
  return `[PGA ${direction}] ${kind} ${json}`
}

/** Print one trace line. Never throws: a log line must not break a wallet call. */
export function pgaTrace(direction: PgaTraceDirection, kind: PgaTraceKind, fields: Record<string, unknown>, maxLine?: number): void {
  try {
    console.log(pgaTraceLine(direction, kind, fields, maxLine))
  } catch {
    /* nothing to do */
  }
}
