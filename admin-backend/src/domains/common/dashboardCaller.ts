/**
 * Who may read the Executive Dashboard's analytics (dashboardTrends, dashboardTrendSeries and the insight cards and
 * tabs), and for which tenant. One helper, so the gate and the tenant resolution cannot drift apart between them.
 */
import { hasPermission } from '@/domains/common/auth.js'
import { getEffectiveTenantForDirector, shouldSkipTenantFiltering } from '@/domains/common/directorModeUtils.js'

/**
 * The analytics read every player of the whitelabel. Agents hold overview.dashboard:view through reporting:read,
 * so they are refused; their dashboard figures come from overviewKPIs, scoped to their own players
 * (services/agentDashboardKPIs.ts).
 */
export function refuseAgentCaller(ctx: any): void {
  if (ctx?.user?.type === 'agent') {
    throw new Error('Forbidden: this dashboard analytics is not available to agents')
  }
}

export interface DashboardCaller {
  /** The tenant to read; undefined in director core mode, which means every whitelabel. */
  tenant?: string
  /** The whitelabel whose settings apply (its timezone, its currency); undefined in core mode. */
  whitelabelId?: string
}

/**
 * The gate (overview.dashboard:view, no agents) and the tenant: a Super Admin in core mode reads every
 * whitelabel, in whitelabel mode the one picked; anyone else reads its own whitelabel.
 */
export function dashboardCaller(ctx: any): DashboardCaller {
  if (!hasPermission(ctx?.permissions ?? [], 'overview.dashboard', 'view')) {
    throw new Error('Forbidden: insufficient permissions to view dashboard')
  }
  refuseAgentCaller(ctx)
  if (shouldSkipTenantFiltering(ctx)) return { tenant: undefined, whitelabelId: undefined }
  const directorTenant = getEffectiveTenantForDirector(ctx)
  return {
    tenant: directorTenant ?? ctx?.tenant ?? ctx?.whitelabel?.id ?? 'default',
    whitelabelId: directorTenant ?? ctx?.whitelabel?.id,
  }
}
