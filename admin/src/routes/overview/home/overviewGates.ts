import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import type { AdminModule } from '@/shared/core/adminModules'

type Perms = { domain: string; actions: string[] }[]

export interface OverviewGates {
  /** NGR hero and the KPI strip; the same rule the API's money gate uses. */
  revenue: boolean
  cash: boolean
  products: boolean
  bets: boolean
  risk: boolean
  players: boolean
  agents: boolean
  /** "All whitelabels" (a Super Admin in core mode) only. */
  whitelabels: boolean
  /** The Needs-you-now chips the viewer may act on. */
  chips: { wd: boolean; dep: boolean; pa: boolean; sp: boolean; ca: boolean; mt: boolean }
}

/** Which blocks of the Overview the viewer sees, from their permissions alone (roles are database records, so no role
 *  name appears here) and the whitelabel's switched-off modules. */
export function overviewGates(perms: Perms, modulesOff: readonly AdminModule[], platformWide: boolean): OverviewGates {
  const can = (domain: string, action: string) => hasPermissionWithNested(perms, domain, action)
  // Any permission on a domain below this one ("reporting.sports:view" under reporting).
  const under = (prefix: string, action: string) =>
    perms.some((p) => p.domain.startsWith(`${prefix}.`) && (p.actions.includes(action) || p.actions.includes('*')))
  const on = (m: AdminModule) => !modulesOff.includes(m)
  // As the API's canSeeDashboardMoney: finance:read, reporting:read or reporting.pnl:view.
  const money = can('finance', 'read') || can('reporting', 'read') || can('reporting.pnl', 'view')
  const reports = (can('reporting', 'read') || under('reporting', 'view')) && (on('sports') || on('casino') || on('matka'))
  const product = (m: 'sports' | 'casino' | 'matka') => on(m) && (can(m, 'read') || can(`${m}.bets`, 'view'))
  const wd = can('payments.withdrawals', 'view')
  return {
    revenue: money,
    cash: money,
    products: reports,
    bets: reports,
    risk: can('reporting.exposure', 'view') && (on('sports') || on('matka')),
    players: can('players.list', 'view') || can('users', 'read'),
    agents: on('agents') && (can('agents.list', 'view') || can('agents', 'view') || can('agents', 'read')),
    whitelabels: platformWide && money,
    chips: { wd, dep: can('payments.deposits', 'view'), pa: wd, sp: product('sports'), ca: product('casino'), mt: product('matka') },
  }
}
