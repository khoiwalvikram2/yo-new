import { hasPermission } from '@src/domains/common/auth.js'

/**
 * Platform standing: the operations only the platform's own Super Admin may run.
 *
 * Several mutations act on the platform itself rather than on one whitelabel: a brand's credit line with the
 * platform, the platform's settlement with a brand, the legacy flat role API (which skips every guard the Roles and
 * Support Admins screens rely on). Each asked for an ordinary permission that a whitelabel's own staff can hold.
 * Measured 2026-12-13 on the live roles: grandwinn's "Reports Viewer" holds `settlements.credit:create`, so it could
 * set any brand's credit line, its own included; every Whitelabel Admin holds `settlements.agent:create` through flat
 * `finance:write`, so it could generate its own brand's settlement with the platform at any share and mark it settled.
 *
 * Platform standing is `all:*`, as everywhere else in this codebase (createWhitelabel, whitelabels, role-name
 * minting, the diagnostic mutations). Only a holder of `all:*` can grant it (ensureActorMayGrantPermissions refuses
 * it to anyone else, and delegation refuses a role carrying it), and a Super Admin's permissions are read from the
 * `default` tenant, so a whitelabel account whose role merely carries a Super-Admin-like name holds nothing there.
 * Agents never hold it (deriveAgentPermissions). If the session ever carries an explicit platform flag, this is the
 * one place to read it.
 *
 * No database: a pure reading of the context buildAuthContext built.
 */
export function isPlatformAdmin(ctx: any): boolean {
  const user = ctx?.user
  if (!user) return false
  if (user.type === 'agent' || user.type === 'crm' || ctx?.crmUser) return false
  return hasPermission(ctx?.permissions ?? [], 'all', '*')
}

/**
 * Refuses everyone but the platform Super Admin. `what` completes "only the platform Super Admin can <what>".
 */
export function requirePlatformAdmin(ctx: any, what: string): void {
  if (!ctx?.user) throw new Error('Unauthorized: authentication required')
  if (!isPlatformAdmin(ctx)) throw new Error(`Forbidden: only the platform Super Admin can ${what}`)
}
