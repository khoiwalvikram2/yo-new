import { z } from 'zod'
import { hasPermission } from '@src/domains/common/auth.js'
import { resolveQtechPlayer } from '../qtechScope.js'
import { loadQtechGwRound, resolveQtechRound, runQtechResolveFollowUps } from '../qtechResolveService.js'

/**
 * Settling or voiding a QTech round by hand (owner 2026-12-14): the platform's Super Admin only
 * (`all:*`), never a whitelabel admin or an agent. The player must be of the whitelabel the session
 * works in, the same check every QTech read makes.
 */
export function requireQtechResolveAccess(ctx: any): void {
  if (!ctx?.user) throw new Error('Unauthorized: authentication required')
  if (ctx.user.type === 'agent' || !hasPermission(ctx?.permissions ?? [], 'all', '*')) {
    throw new Error('Forbidden: only a Super Admin may settle or void a QTech round by hand')
  }
}

const RoundId = z.string().trim().min(1, 'Invalid round ID').max(128, 'Invalid round ID')

const ResolveInput = z.object({
  playerId: z.union([z.string(), z.number()]),
  roundId: RoundId,
  action: z.enum(['SETTLE', 'VOID']),
  payout: z.number().finite().nullish(),
  reason: z.string().trim().min(3, 'Write the reason for this action (at least 3 characters).').max(500),
})

const actorOf = (ctx: any): string => String(ctx?.user?.sub ?? ctx?.user?.id ?? 'unknown')

export const qtechResolveResolvers = {
  Query: {
    qtechGwRound: async (_: unknown, args: { playerId?: unknown; roundId?: unknown }, ctx: any) => {
      requireQtechResolveAccess(ctx)
      const roundId = RoundId.parse(args.roundId)
      const { userId, tenant } = await resolveQtechPlayer(ctx, args.playerId)
      return loadQtechGwRound(userId, tenant, roundId)
    },
  },
  Mutation: {
    resolveQtechRound: async (_: unknown, args: { input?: unknown }, ctx: any) => {
      requireQtechResolveAccess(ctx)
      const parsed = ResolveInput.safeParse(args.input)
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Invalid input')
      const input = parsed.data
      if (input.action === 'SETTLE' && input.payout == null) throw new Error('Enter the round\'s total payout: 0 or more.')
      const { userId, tenant } = await resolveQtechPlayer(ctx, input.playerId)
      const result = await resolveQtechRound({
        userId,
        tenant,
        roundId: input.roundId,
        action: input.action,
        payout: input.payout ?? null,
        reason: input.reason,
        actorId: actorOf(ctx),
      })
      // Referral share and the report rebuild run after the answer; a failure there is logged.
      void runQtechResolveFollowUps(result).catch(() => undefined)
      const { followUps: _followUps, ...answer } = result
      return answer
    },
  },
}
