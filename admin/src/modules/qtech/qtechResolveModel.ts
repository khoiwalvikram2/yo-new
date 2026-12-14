/**
 * Settling or voiding a QTech round QT left open, by hand (owner 2026-12-14). The server
 * (admin-backend qtechResolveService) books it the way QT's completing deposit or rollback would;
 * this file holds the shapes and the screen's rules.
 */
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import type { FormatAmount } from './qtechModel'

export type QtechResolveAction = 'SETTLE' | 'VOID'

export interface QtechAdminResolution {
  action: QtechResolveAction
  payout: number | null
  credit: number | null
  reason: string
  actorId: string
  at: string
}

export interface QtechGwRoundBet {
  id: string
  stake: number
  interimPaid: number
  walletType: string
  placedAt: string
}

/** GW's own side of a QTech round. */
export interface QtechGwRound {
  roundId: string
  currency: string | null
  openBets: QtechGwRoundBet[]
  totalStake: number
  interimPaid: number
  closedBets: number
  /** Why the round cannot be resolved now; null when it can. */
  block: string | null
  adminResolution: QtechAdminResolution | null
}

export interface QtechResolveResult {
  roundId: string
  action: QtechResolveAction
  status: string
  betCount: number
  credited: number
  net: number
}

type Permissions = Parameters<typeof hasPermissionWithNested>[0]

/** The platform's Super Admin only (all:*), never an agent. The server decides; this only hides the panel. */
export function canResolveQtech(input: { isAgent: boolean; permissions?: Permissions }): boolean {
  if (input.isAgent) return false
  return hasPermissionWithNested(input.permissions ?? [], 'all', '*')
}

const money = (n: number): number => Math.round(n * 100) / 100

export type QtechSettlePreview =
  | { ok: true; status: 'won' | 'lost'; net: number; credit: number }
  | { ok: false; message?: string }

/** What settling with this total payout will book: the same arithmetic as the server. */
export function qtechSettlePreview(gw: { totalStake: number; interimPaid: number }, payout: number | null): QtechSettlePreview {
  if (payout == null || !Number.isFinite(payout) || payout < 0) return { ok: false }
  const total = money(payout)
  if (total < money(gw.interimPaid)) {
    return { ok: false, message: `QT already paid ${money(gw.interimPaid).toFixed(2)} on this round. The total payout cannot be less.` }
  }
  return { ok: true, status: total > 0 ? 'won' : 'lost', net: money(total - gw.totalStake), credit: money(total - gw.interimPaid) }
}

/** One line for a round an admin already closed. */
export function qtechResolutionSummary(resolution: QtechAdminResolution, currency: string | null | undefined, format: FormatAmount): string {
  const cur = currency || undefined
  if (resolution.action === 'VOID') return `Voided by hand: ${format(resolution.credit ?? 0, cur)} refunded`
  return `Settled by hand with a total payout of ${format(resolution.payout ?? 0, cur)}`
}
