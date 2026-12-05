/**
 * PGA sessions and players by hand (guide §3.7 /sessions/{sessionId}/terminate, §3.9 /players/status).
 *
 * Usage (from shared/):
 *   npm run pga:player -- sessions <userId>         the player's last 20 PGA launches (our database only)
 *   npm run pga:player -- terminate <sessionId>     end one PGA game session (a logout): new bets on it
 *                                                    are refused; late payouts and rollbacks still arrive
 *   npm run pga:player -- block <userId>            block the player at PGA: every open session ends,
 *                                                    launches answer PLAYER_BLOCKED
 *   npm run pga:player -- unblock <userId>          restore the player at PGA
 *
 * GW is the source of truth: user-backend blocks a player at PGA when it refuses one of their stakes,
 * and a launch that GW allows restores a player PGA still has blocked. So a block made here lasts
 * only until the player's next launch: to keep someone out, block them in GW (admin) as well.
 *
 * Env (shared/.env): PGA_API_BASE_URL, PGA_SITE_ID, PGA_API_KEY, PGA_API_SECRET; DATABASE_URL for
 * `sessions`. PGA allow-lists the caller's IP: run it from a server PGA has on its list.
 */
import './loadEnv.js'
import { pgaSetPlayerStatus, pgaTerminateSession, type PgaApiConfig, type PgaControlResult } from '../src/casino/pgaApi.js'

const USAGE = 'usage: npm run pga:player -- sessions <userId> | terminate <sessionId> | block <userId> | unblock <userId>'

function pgaConfig(): PgaApiConfig {
  const baseUrl = process.env.PGA_API_BASE_URL?.trim()
  const siteId = process.env.PGA_SITE_ID?.trim()
  const keyId = process.env.PGA_API_KEY?.trim()
  const secret = process.env.PGA_API_SECRET?.trim()
  if (!baseUrl || !siteId || !keyId || !secret) {
    throw new Error('PGA_API_BASE_URL, PGA_SITE_ID, PGA_API_KEY and PGA_API_SECRET must be set in shared/.env.')
  }
  return { baseUrl, siteId, keyId, secret }
}

function userIdArg(value: string | undefined): number {
  const id = Number(value)
  if (!value || !Number.isSafeInteger(id) || id <= 0) throw new Error(`a player id (users.id) is needed\n${USAGE}`)
  return id
}

function report(action: string, result: PgaControlResult): number {
  switch (result.outcome) {
    case 'done':
      console.log(`${action}: OK${result.terminatedSessions != null ? ` (${result.terminatedSessions} session(s) ended)` : ''}`)
      return 0
    case 'absent':
      console.log(`${action}: nothing to do at PGA (${result.code}${result.traceId ? `, traceId ${result.traceId}` : ''})`)
      return 0
    case 'refused':
      console.error(`${action}: PGA answered ${result.code}${result.traceId ? `, traceId ${result.traceId}` : ''}`)
      return 1
    case 'failed':
      console.error(`${action}: no answer from PGA (${result.error}); it is safe to run it again`)
      return 1
  }
}

async function main(): Promise<number> {
  const [command, arg] = process.argv.slice(2)
  switch (command) {
    case 'sessions': {
      const userId = userIdArg(arg)
      const { pool } = await import('../src/db/client.js')
      try {
        const { rows } = await pool.query(
          `SELECT created_at, session_id, game_code, wallet_type FROM pga_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
          [userId]
        )
        if (!rows.length) console.log(`Player ${userId} has no PGA launch.`)
        for (const r of rows) {
          console.log(`${new Date(r.created_at).toISOString()}  ${String(r.session_id ?? '(launch not answered)').padEnd(40)} ${String(r.game_code ?? '-').padEnd(32)} ${r.wallet_type}`)
        }
      } finally {
        await pool.end()
      }
      return 0
    }
    case 'terminate': {
      const sessionId = (arg ?? '').trim()
      if (!sessionId || sessionId.length > 128) throw new Error(`a PGA sessionId is needed (see: sessions <userId>)\n${USAGE}`)
      return report(`terminate ${sessionId}`, await pgaTerminateSession(pgaConfig(), sessionId))
    }
    case 'block':
    case 'unblock': {
      const userId = userIdArg(arg)
      const code = report(`${command} player ${userId}`, await pgaSetPlayerStatus(pgaConfig(), String(userId), command === 'block' ? 'BLOCKED' : 'ACTIVE'))
      if (command === 'block' && code === 0) console.log('Note: the next launch GW allows restores the player; block them in GW too to keep them out.')
      return code
    }
    default:
      throw new Error(USAGE)
  }
}

// exitCode, not process.exit(): on Windows, exiting while fetch's keep-alive sockets close aborts Node.
main()
  .then((code) => { process.exitCode = code })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  })
