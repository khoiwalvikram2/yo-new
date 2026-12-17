/**
 * The dashboard's operations figures as one tenant's reads give them, and how "All whitelabels" adds tenants up:
 * money (OPERATIONS_MONEY) multiplied by each tenant's factor into the platform currency, counts added as they are,
 * events and draws awaiting settlement counted once across tenants (two whitelabels can bet on one event), and the
 * section flags combined as the platform-wide reads combined them. The fixed settings (onlineWindowMins,
 * staleSportsHours, casinoStuckMinutes) are not added; dashboardOperationsService sets them.
 */
import type { DashboardOperations } from '@/services/dashboardOperationsService.js'

/** Every money figure of the answer (each Float of DashboardOperations). */
export const OPERATIONS_MONEY = [
  'directDeposits', 'manualDeposits', 'directWithdrawals', 'manualWithdrawals', 'pendingDepositAmount',
  'pendingWithdrawalAmount', 'walletBalance', 'bonusGiven', 'chipsDepositedByWhitelabel', 'chipsDepositedByAgents',
  'chipsWithdrawnByWhitelabel', 'chipsWithdrawnByAgents', 'chipsGivenToAgents', 'creditLimit', 'creditUsed',
  'creditAvailable', 'settledAmount', 'chipsWithPlayers',
] as const satisfies ReadonlyArray<keyof DashboardOperations>

/** Every count that adds up across tenants (a player, request, bet or agent belongs to one tenant). */
export const OPERATIONS_COUNTS = [
  'pendingDepositRequests', 'pendingWithdrawalRequests', 'pendingPayoutAccounts', 'onlineNow', 'loggedInPlayers',
  'playersWhoBet', 'playersWithOpenBet', 'betsPlaced', 'registeredToday', 'inactivePlayers', 'suspendedPlayers',
  'sharingAgentsActive', 'commissionAgentsActive', 'directPlayers', 'agentPlayers', 'creditAgentsActive',
  'staleSportsBets', 'stuckCasinoRounds', 'overdueMatkaBets',
] as const satisfies ReadonlyArray<keyof DashboardOperations>

/** The counts of distinct events and draws, worked out from the ids each tenant reads. */
export const OPERATIONS_DISTINCT = { staleSportsEvents: 'staleEvents', overdueMatkaMarkets: 'overdueMarkets' } as const

/** Settings the answer reports, not figures. */
export const OPERATIONS_FIXED = ['onlineWindowMins', 'staleSportsHours', 'casinoStuckMinutes'] as const

/** What the showB2C and showCredit flags are worked out from. */
export interface OperationsFlags {
  creditPlayers: number
  cashPlayers: number
  /** CREDIT agents of any status. */
  creditAgents: number
  gatewayEnabled: boolean
  methodsEnabled: boolean
}

/** One tenant's operations reads, or several tenants' added up. Money is in one currency. */
export interface OperationsPart {
  money: Record<(typeof OPERATIONS_MONEY)[number], number>
  counts: Record<(typeof OPERATIONS_COUNTS)[number], number>
  flags: OperationsFlags
  /** Events with an open sports bet older than STALE_SPORTS_HOURS. */
  staleEvents: string[]
  /** Draws with an overdue open matka bet. */
  overdueMarkets: string[]
  /** When the oldest PENDING deposit / withdrawal request was made; null when none waits. */
  oldestPendingDepositAt: Date | null
  oldestPendingWithdrawalAt: Date | null
}

/** The earlier of two instants, either of which may be missing. */
const earlier = (a: Date | null, b: Date | null) => (a && b ? (a <= b ? a : b) : a ?? b)

/** Adds the parts: money times its factor, counts as they are, ids once, flags as one. */
export function addOperationsParts(parts: ReadonlyArray<{ value: OperationsPart; factor: number }>): OperationsPart {
  const money = Object.fromEntries(OPERATIONS_MONEY.map((key) => [key, 0])) as OperationsPart['money']
  const counts = Object.fromEntries(OPERATIONS_COUNTS.map((key) => [key, 0])) as OperationsPart['counts']
  const flags: OperationsFlags = { creditPlayers: 0, cashPlayers: 0, creditAgents: 0, gatewayEnabled: false, methodsEnabled: false }
  const staleEvents = new Set<string>()
  const overdueMarkets = new Set<string>()
  let oldestPendingDepositAt: Date | null = null
  let oldestPendingWithdrawalAt: Date | null = null
  for (const { value, factor } of parts) {
    for (const key of OPERATIONS_MONEY) money[key] += value.money[key] * factor
    for (const key of OPERATIONS_COUNTS) counts[key] += value.counts[key]
    flags.creditPlayers += value.flags.creditPlayers
    flags.cashPlayers += value.flags.cashPlayers
    flags.creditAgents += value.flags.creditAgents
    flags.gatewayEnabled ||= value.flags.gatewayEnabled
    flags.methodsEnabled ||= value.flags.methodsEnabled
    value.staleEvents.forEach((id) => staleEvents.add(id))
    value.overdueMarkets.forEach((id) => overdueMarkets.add(id))
    oldestPendingDepositAt = earlier(oldestPendingDepositAt, value.oldestPendingDepositAt)
    oldestPendingWithdrawalAt = earlier(oldestPendingWithdrawalAt, value.oldestPendingWithdrawalAt)
  }
  return {
    money, counts, flags, staleEvents: [...staleEvents], overdueMarkets: [...overdueMarkets],
    oldestPendingDepositAt, oldestPendingWithdrawalAt,
  }
}
