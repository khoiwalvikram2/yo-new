import { pgaSetPlayerStatus, type PgaApiConfig, type PgaControlResult } from '@shared/casino/pgaApi.js'
import { getPgaCasinoEnv, type PgaCasinoEnv } from '../../config/env.js'

/**
 * GW's player blocks, mirrored onto PGA (guide §3.9 /players/status).
 *
 * GW stops a player betting in several places (account status, the casino switch, the agent
 * branch, the player's domains), and none of them tells PGA. The wallet refuses their stakes
 * anyway, but a game they already have open keeps running and cannot take a bet. So when the
 * wallet refuses a stake for one of those reasons, PGA is told the player is BLOCKED: their open
 * sessions there end at once (late payouts and rollbacks still arrive, §3.7) and new launches are
 * refused with PLAYER_BLOCKED.
 *
 * The way back is the launch: a launch that passes every GW gate and still gets PLAYER_BLOCKED
 * sends ACTIVE and tries once more (pgaCasinoLaunchService). So GW stays the one source of truth,
 * and a block made at PGA alone (the pga:player script) lasts only until the player's next launch.
 *
 * Calls run after the wallet transaction commits, never inside it, and never fail a callback.
 */

const LOG_PREFIX = '[PgaPlayerSync]'
/** At most one BLOCKED call a minute per player: a refused game can send several stakes. */
const BLOCK_THROTTLE_MS = 60_000
const MAX_TRACKED_PLAYERS = 10_000

export function pgaApiConfig(env: PgaCasinoEnv): PgaApiConfig {
  return { baseUrl: env.PGA_API_BASE_URL, keyId: env.PGA_API_KEY, secret: env.PGA_API_SECRET, siteId: env.PGA_SITE_ID, trace: env.PGA_LOG }
}

/** When each player was last reported BLOCKED (ms), in this process. */
const blockedAt = new Map<number, number>()

interface SyncOptions {
  fetchImpl?: typeof fetch
  now?: number
}

function logResult(action: string, userId: number, result: PgaControlResult, extra: Record<string, unknown> = {}): void {
  const fields = {
    userId,
    outcome: result.outcome,
    ...('code' in result ? { code: result.code } : {}),
    ...('traceId' in result && result.traceId ? { traceId: result.traceId } : {}),
    ...('terminatedSessions' in result && result.terminatedSessions != null ? { terminatedSessions: result.terminatedSessions } : {}),
    ...(result.outcome === 'failed' ? { error: result.error } : {}),
    ...extra,
  }
  if (result.outcome === 'done' || result.outcome === 'absent') console.log(`${LOG_PREFIX} ${action}`, fields)
  else console.warn(`${LOG_PREFIX} ${action} not applied`, fields)
}

/**
 * Tell PGA the player is BLOCKED. Null when PGA is not configured or the player was reported in
 * the last minute. A player who never launched a PGA game has nothing to block ('absent').
 */
export async function blockPgaPlayer(userId: number, reason: string, options: SyncOptions = {}): Promise<PgaControlResult | null> {
  const env = getPgaCasinoEnv()
  if (!env) return null
  const now = options.now ?? Date.now()
  const last = blockedAt.get(userId)
  if (last !== undefined && now - last < BLOCK_THROTTLE_MS) return null
  if (blockedAt.size >= MAX_TRACKED_PLAYERS) blockedAt.clear()
  blockedAt.set(userId, now)
  const result = await pgaSetPlayerStatus(pgaApiConfig(env), String(userId), 'BLOCKED', { fetchImpl: options.fetchImpl })
  // Outcome unknown: let the next refused stake try again.
  if (result.outcome === 'failed') blockedAt.delete(userId)
  logResult('player blocked at PGA', userId, result, { reason })
  return result
}

/** Tell PGA the player is ACTIVE again. Null when PGA is not configured. */
export async function unblockPgaPlayer(userId: number, options: SyncOptions = {}): Promise<PgaControlResult | null> {
  const env = getPgaCasinoEnv()
  if (!env) return null
  blockedAt.delete(userId)
  const result = await pgaSetPlayerStatus(pgaApiConfig(env), String(userId), 'ACTIVE', { fetchImpl: options.fetchImpl })
  logResult('player restored at PGA', userId, result)
  return result
}
