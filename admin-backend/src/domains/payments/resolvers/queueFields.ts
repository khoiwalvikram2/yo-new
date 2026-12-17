import { hasPermission } from '@/domains/common/auth.js'
import { getEffectiveTenantForDirector } from '@src/domains/common/directorModeUtils.js'
import { readPaymentPlayerContext, readReviewerNames, readUtrMatches } from '@src/repos/payments/paymentQueueReads.js'

const QUEUE_DOMAINS = ['payments.withdrawals', 'payments.deposits']
const QUEUE_ACTIONS = ['view', 'approve', 'reject']

/** Any view/approve/reject on withdrawals or deposits; Commission agents never, as on every payment read. */
async function requirePaymentQueueRead(ctx: any) {
  if (!ctx?.user) throw new Error('Unauthorized: authentication required')
  if (ctx.user.type === 'agent' && ctx.user.agentId) {
    const { AgentsRepo } = await import('@/repos/agents/AgentsRepo.js')
    const agent = await new AgentsRepo().findById(ctx.user.agentId)
    if (agent?.schemeType === 'COMMISSION') throw new Error('Commission agents cannot access payment requests')
  }
  const perms = ctx.permissions ?? []
  if (!QUEUE_DOMAINS.some(domain => QUEUE_ACTIONS.some(action => hasPermission(perms, domain, action)))) {
    throw new Error('Forbidden: insufficient permissions for payment requests')
  }
}

/** A reviewer name for a request that did not come through a list (mutation results, subscription events). */
async function reviewerNameOf(parent: { reviewerId?: string | null; reviewerName?: string | null }) {
  if (parent.reviewerName !== undefined) return parent.reviewerName
  const id = Number(parent.reviewerId)
  return parent.reviewerId ? ((await readReviewerNames([id])).get(id) ?? null) : null
}

export const paymentQueueQueryResolvers = {
  adminPaymentPlayerContext: async (_: unknown, args: { userId: string }, ctx: any) => {
    await requirePaymentQueueRead(ctx)
    const userId = Number(args.userId)
    if (!Number.isSafeInteger(userId) || userId <= 0) return null
    const tenant = getEffectiveTenantForDirector(ctx) ?? (ctx?.tenant ?? ctx?.whitelabel?.id ?? 'default')
    return readPaymentPlayerContext(userId, tenant)
  },
}

/** Lists fill these in one batch per page; the field resolvers answer for a single request returned elsewhere. */
export const paymentQueueTypeResolvers = {
  AdminWithdrawalRequest: { reviewerName: reviewerNameOf },
  DepositRequest: {
    reviewerName: reviewerNameOf,
    utrMatches: async (parent: { id: string; tenant: string; utr: string | null; utrMatches?: unknown }) =>
      parent.utrMatches ?? (await readUtrMatches(parent.tenant, [{ id: String(parent.id), utr: parent.utr }])).get(String(parent.id)) ?? [],
  },
}
