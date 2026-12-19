/**
 * Which of a whitelabel's module switches decides a dashboard drilldown (owner, 2026-12-10). A kind or bets list that
 * belongs to an off module is refused for the whitelabel's staff; the mixed bets lists (the period's bets, the open
 * book, exposure) leave the off products out instead (dashboardDrilldownService's labelledBets). Overall money
 * figures (GGR, turnover, gross revenue, net GGR, balances) stay as they are.
 */
import type { AdminModule } from '@shared/access/adminModules.js'
import { moduleOffMessage } from '@src/domains/common/moduleAccess.js'

const KIND_MODULES: Record<string, AdminModule[]> = {
  agents: ['agents'],
  agent_players: ['agents'],
  agent_commission: ['agents'],
  chip_moves: ['agents'],
  settlements: ['agents'],
  credit_players: ['agents'],
  bonus_awards: ['bonuses'],
  bonus_paid: ['bonuses'],
  // The Net Position card's lists: the bonus list is the bonuses module's; credit players are the agents
  // module's, as credit_players is. Its money lists (deposits, withdrawals, balances) belong to no switch.
  np_bonus: ['bonuses'],
  np_chips: ['agents'],
  np_direct_credit: ['agents'],
}

/** The `bets` kind's product-specific args (dashboardDrilldownService's betFilter). */
function betsArgModules(arg: string): AdminModule[] {
  if (arg === 'unmatched' || arg === 'stale' || arg.startsWith('sport:') || arg.startsWith('event:')) return ['sports']
  if (arg === 'stuck') return ['casino']
  if (arg === 'overdue' || arg === 'product:matka' || arg.startsWith('draw:')) return ['matka']
  return []
}

/** The modules a drilldown belongs to; empty when no single switch decides it. */
export function drilldownModules(kind: string, arg: string | null | undefined): AdminModule[] {
  if (kind === 'bets') return betsArgModules((arg ?? '').trim())
  // The GGR Breakdown card's lists (owner 2026-12-19): the arg is the product, and its module decides.
  if (kind === 'ggr_bets' || kind === 'ggr_wins') {
    const product = (arg ?? '').trim()
    return product === 'sports' || product === 'casino' || product === 'matka' ? [product] : []
  }
  return KIND_MODULES[kind] ?? []
}

/** The refusal for a drilldown whose module is off, or null. */
export function drilldownRefusal(kind: string, arg: string | null | undefined, modulesOff: readonly AdminModule[] | null | undefined): string | null {
  const off = drilldownModules(kind, arg).find((m) => (modulesOff ?? []).includes(m))
  return off ? moduleOffMessage(off) : null
}
