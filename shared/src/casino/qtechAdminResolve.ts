/**
 * Marks left on a casino bet that an admin settled or voided by hand, instead of the provider.
 *
 * The admin's QTech "Resolve" (admin-backend qtechResolveService) and the server scripts
 * `settle:casino-bets` / `void:casino-bets` write the same markers. The player-site QTech wallet reads
 * them (owner 2026-12-14): money QT sends later for such a round is acknowledged but not paid, and the
 * admins are alerted, so a round is never paid twice.
 */

export const ADMIN_SETTLE_PREFIX = 'ADMINSETTLE-'
export const ADMIN_VOID_PREFIX = 'ADMINVOID-'

/** metadata key of the admin screen's record of what was done (action, payout, reason, actor, time). */
export const QTECH_ADMIN_RESOLUTION_KEY = 'qtAdminResolution'

export interface AdminResolvableBet {
  resultTransactionId?: string | null
  rollbackTransactionId?: string | null
  metadata?: unknown
}

/** True when an admin, not the provider, closed this bet. */
export function isAdminResolvedQtechBet(bet: AdminResolvableBet): boolean {
  if (bet.resultTransactionId?.startsWith(ADMIN_SETTLE_PREFIX)) return true
  if (bet.rollbackTransactionId?.startsWith(ADMIN_VOID_PREFIX)) return true
  const meta = bet.metadata
  return meta != null && typeof meta === 'object' && (meta as Record<string, unknown>)[QTECH_ADMIN_RESOLUTION_KEY] != null
}
