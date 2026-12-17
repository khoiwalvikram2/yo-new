/**
 * The dashboard's money gate (dashboard rethink, 2026-12-16): overview.dashboard:view lets a staff member reach the
 * dashboard; its revenue and cash figures also need finance:read, reporting:read or reporting.pnl:view. Queries that
 * are all money refuse without it; mixed ones (dashboardOperations, realtimeSnapshot, dashboardPace) answer their
 * counts and null their money, and say so with `money: false`.
 */
import { hasPermission } from '@/domains/common/auth.js'

type Perms = Parameters<typeof hasPermission>[0]

export const DASHBOARD_MONEY_REFUSAL = 'Forbidden: dashboard money needs finance or reporting access'

export function canSeeDashboardMoney(perms: Perms): boolean {
  return hasPermission(perms, 'finance', 'read')
    || hasPermission(perms, 'reporting', 'read')
    || hasPermission(perms, 'reporting.pnl', 'view')
}

/** The Overview's biggest bets and top winners: reporting:read or any reporting.* view (spec, "Calls made" 1). */
export function canSeeDashboardBets(perms: Perms): boolean {
  return hasPermission(perms, 'reporting', 'read')
    || (perms ?? []).some((p) => p.domain.startsWith('reporting.') && hasPermission(perms, p.domain, 'view'))
}

/** For a query that is all money: refuses a caller without the money gate. */
export function requireDashboardMoney(ctx: any): void {
  if (!canSeeDashboardMoney(ctx?.permissions ?? [])) throw new Error(DASHBOARD_MONEY_REFUSAL)
}

/** A copy of `value` with the money keys set to null. */
export function stripDashboardMoney<T extends object>(value: T, moneyKeys: ReadonlyArray<keyof T>): T {
  const copy = { ...value }
  for (const key of moneyKeys) (copy as Record<keyof T, unknown>)[key] = null
  return copy
}

/** A mixed answer as the caller may see it: with `money`, and its money keys null when that is false. */
export function gateDashboardMoney<T extends object>(ctx: any, value: T, moneyKeys: ReadonlyArray<keyof T>): T & { money: boolean } {
  const money = canSeeDashboardMoney(ctx?.permissions ?? [])
  return { ...(money ? value : stripDashboardMoney(value, moneyKeys)), money }
}
