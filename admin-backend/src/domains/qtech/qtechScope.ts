import { and, eq } from 'drizzle-orm'
import { users } from '@shared/db/schema.js'
import { db } from '@src/db/client.js'
import { allowedBetDomains } from '@src/domains/bets/resolvers/queries.js'
import { PlayerAuthService } from '@src/domains/players/services/PlayerAuthService.js'

/**
 * Who may read QTech's record of a player.
 *
 * One QT operator account serves every whitelabel of a deployment and QT knows a player only by
 * `users.id`, so QT cannot scope anything: every report call is tied here to the caller's own
 * whitelabel, and for an agent to its own downline, before QT is asked.
 */

/** The same answer for "does not exist" and "not yours": an id is never confirmed to a stranger. */
export const QTECH_PLAYER_NOT_FOUND = 'Player not found'

export interface QtechPlayerScope {
  userId: number
  tenant: string
}

/**
 * A session that may see casino bets: `casino.bets:view`, and for an agent casino among its allowed
 * domains (the Bet List's own rule). Call it before reading any argument.
 */
export function requireQtechAccess(ctx: any): void {
  if (!ctx?.user) throw new Error('Unauthorized: authentication required')
  if (!allowedBetDomains(ctx).casino) throw new Error('Forbidden: insufficient permissions for casino.bets:view')
}

function parsePlayerId(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const s = String(value)
  if (!/^\d{1,10}$/.test(s)) return null
  const n = Number(s)
  return n > 0 && n <= 2147483647 ? n : null
}

/** The player, once it is known to be the caller's to see. Its id as a string is QT's `playerId`. */
export async function resolveQtechPlayer(ctx: any, playerId: unknown): Promise<QtechPlayerScope> {
  const userId = parsePlayerId(playerId)
  if (userId == null) throw new Error('Invalid player ID')
  const tenant: string = ctx?.tenant ?? ctx?.whitelabel?.id ?? 'default'

  const [row] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, userId), eq(users.tenant, tenant))).limit(1)
  if (!row) throw new Error(QTECH_PLAYER_NOT_FOUND)

  if (ctx?.user?.type === 'agent') {
    const agentId = ctx.user.agentId
    const own = agentId ? await new PlayerAuthService().canAgentAccessPlayer(String(agentId), userId, tenant) : false
    if (!own) throw new Error(QTECH_PLAYER_NOT_FOUND)
  }
  return { userId, tenant }
}
