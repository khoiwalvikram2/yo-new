import { createHash } from 'node:crypto'
import { pgaLogBody, pgaLogShort, pgaLogValue, pgaTraceFromEnv, pgaTraceId } from '@shared/casino/pgaLog.js'

/**
 * QTech request / response trace for the server terminal (owner 2026-12-16: "logs lga do qtechcasino k
 * according sare chijo me"). One line per message, the fields as JSON after a fixed tag, so
 * `pm2 logs <user-api> | grep "\[QT "` shows the whole exchange:
 *
 *   [QT LAUNCH] request    a player opened a QT game (who, which game, which wallet)
 *   [QT LAUNCH] response   the launch outcome: the wallet session it minted, or why it was refused
 *   [QT OUT] request       what GW sent QT (auth token, launch-url)
 *   [QT OUT] response      what QT answered, or why there was no answer
 *   [QT IN] request        a wallet callback QT sent GW (session, balance, transactions, rollback, bonus)
 *   [QT IN] response       what GW answered; a refused Wallet-Session also says what that token is
 *
 * A request and its response carry the same `id`. One launch is followed through its wallet session:
 * the LAUNCH response, the launch-url request (walletSessionId) and every callback (walletSession)
 * print the same shortened token.
 *
 * Never printed: the QT password, the Pass-Key, the bearer token. Shortened (first 4 chars and the
 * length): wallet sessions, the operator username, access tokens, and the query values of game URLs.
 * A refused Pass-Key prints only its length and an 8-hex SHA-256 fingerprint, beside ours, so a
 * wrong key can be told apart from a missing one without the key reaching the log.
 *
 * Switch: QT_LOG. On unless QT_LOG is 0 / off / false / no.
 */

export type QtTraceDirection = 'IN' | 'OUT' | 'LAUNCH'
export type QtTraceKind = 'request' | 'response'

/** One log line; a wallet callback is a few hundred bytes, so this only ever cuts junk. */
export const QT_LOG_MAX_LINE = 6000
/** A request whose Pass-Key was refused may be anybody's: it gets a short line. */
export const QT_LOG_MAX_REFUSED_LINE = 700

/** Field names whose string value is a credential or a session: always shortened. */
const SECRET_KEY = /session|pass[-_]?key|password|passwd|token|secret|authorization|bearer/i
const MAX_DEPTH = 8

/** Read a QT_LOG value: on unless 0 / off / false / no (unset, empty or a typo leave it on). */
export function qtTraceFromEnv(value: string | null | undefined): boolean {
  return pgaTraceFromEnv(value, true)
}

/** Whether QT traffic is traced. Read on every call (cheap), so it works before QT is configured. */
export function qtTraceEnabled(): boolean {
  return qtTraceFromEnv(process.env.QT_LOG)
}

export const qtTraceId = pgaTraceId

/** "3b03c260-2cf4-..." -> "3b03***(36)". */
export function qtLogShort(value: string | null | undefined): string | undefined {
  return pgaLogShort(value)
}

/** 8 hex chars of SHA-256: tells two keys apart, says nothing usable about either. */
export function qtLogFingerprint(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 8)
}

/** A copy with every credential- or session-named string shortened, nested objects included. */
function redact(value: unknown, depth = 0): unknown {
  if (value == null || typeof value !== 'object' || depth >= MAX_DEPTH) return value
  if (Buffer.isBuffer(value) || value instanceof Error || value instanceof Date) return value
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) && (typeof item === 'string' || typeof item === 'number')
      ? qtLogShort(String(item))
      : redact(item, depth + 1)
  }
  return out
}

/** A value as it may be printed: secrets shortened, URLs' query values shortened, long text cut. */
export function qtLogValue(value: unknown): unknown {
  return pgaLogValue(redact(value))
}

/** A body as it arrived (JSON parsed so it prints as fields), ready for qtLogValue. */
export const qtLogBody = pgaLogBody

/** The line qtTrace prints (exported for the tests). */
export function qtTraceLine(direction: QtTraceDirection, kind: QtTraceKind, fields: Record<string, unknown>, maxLine = QT_LOG_MAX_LINE): string {
  let json: string
  try {
    json = JSON.stringify(qtLogValue(fields))
  } catch {
    json = '"<unprintable>"'
  }
  if (json.length > maxLine) json = `${json.slice(0, maxLine)}...(+${json.length - maxLine} chars)`
  return `[QT ${direction}] ${kind} ${json}`
}

/** Print one trace line. Never throws: a log line must not break a wallet call or a launch. */
export function qtTrace(direction: QtTraceDirection, kind: QtTraceKind, fields: Record<string, unknown>, maxLine?: number): void {
  try {
    console.log(qtTraceLine(direction, kind, fields, maxLine))
  } catch {
    /* nothing to do */
  }
}
