/**
 * Who an admin-panel caller may act on when a mutation names a target user id.
 *
 * Players, staff and the platform's own Super Admin all live in the `users` table, and the player and account
 * mutations take a bare id. Holding the permission for the action was the whole check, plus a tenant filter in the
 * write: a support admin holding `players.profile:change-password` (flat `players:manage`) could set the Whitelabel
 * Admin's password through the player password dialog, and staff of the `default` tenant holding
 * `players.profile:update` could suspend the platform Super Admin. The permission says what may be done; this says
 * to whom.
 *
 * The rules, in order:
 *   1. no such account                          -> "User not found"
 *   2. the platform Super Admin                 -> anyone, in any tenant (the resolvers' tenant filter still applies)
 *   3. an account of another tenant             -> "User not found", exactly like one that does not exist
 *   4. a platform account (the `default` tenant's Super Admin, or a holder of `all:*` there)
 *                                               -> the platform Super Admin only
 *   5. a staff account (any role in its tenant, the rule of memory gw-staff-are-not-players)
 *        - a player action ('player' scope: wallet, bonus, limits, password, status of a player...) -> refused:
 *          staff are not players, and the player screens are not how staff accounts are managed;
 *        - an account action ('account' scope: status, password-reset flag, force logout, IP allowlist, which the
 *          Support Admins screen uses) -> only a caller holding `security.support-admins:update`, never an agent;
 *        - and a holder of the whitelabel's administrator role -> the platform Super Admin only (owner 2026-12-18:
 *          a Whitelabel Admin may create another, but only a Super Admin deactivates or removes one);
 *   6. an agent caller                          -> only the players of its own subtree (and their referrals)
 *
 * decideUserTarget is the rule and touches nothing; assertCanActOnUser reads the target and applies it.
 */
import { hasPermission } from '@src/domains/common/auth.js'
import { getEffectiveTenantForDirector } from '@src/domains/common/directorModeUtils.js'
import { isPlatformAdmin } from '@src/domains/common/platformAdmin.js'
import { isSuperAdminRoleName, isWhitelabelAdminRole } from '@src/domains/common/roleNames.js'

/** 'player': the action only makes sense on a player. 'account': it is also how staff accounts are managed. */
export type UserTargetScope = 'player' | 'account'

export type TargetCaller = {
  kind: 'admin' | 'agent'
  /** Platform standing (isPlatformAdmin). */
  platformAdmin: boolean
  /** The tenant the caller is working in. */
  tenant: string
  /** Holds security.support-admins:update: may manage the staff accounts of its tenant. */
  mayManageStaff: boolean
}

export type TargetAccount = {
  tenant: string
  /** Names of the roles the account holds in its own tenant. Any role at all makes it staff. */
  roles: string[]
  /** The `default` tenant's Super Admin, or a holder of `all:*` there. */
  platformAccount: boolean
  /** For an agent caller: one of the players of its subtree. */
  inCallerDownline: boolean
  /** Holds its tenant's administrator role (isWhitelabelAdminRole): acted on by the platform Super Admin only. */
  whitelabelAdmin?: boolean
}

export type TargetRefusal = 'not_found' | 'other_tenant' | 'platform_admin' | 'staff_account' | 'whitelabel_admin' | 'not_own_player'
export type TargetDecision = { ok: true } | { ok: false; reason: TargetRefusal }

export function decideUserTarget(caller: TargetCaller, target: TargetAccount | null, scope: UserTargetScope): TargetDecision {
  if (!target) return { ok: false, reason: 'not_found' }
  if (caller.platformAdmin) return { ok: true }
  if (target.tenant !== caller.tenant) return { ok: false, reason: 'other_tenant' }
  if (target.platformAccount) return { ok: false, reason: 'platform_admin' }
  if (target.roles.length > 0) {
    if (caller.kind === 'agent' || scope === 'player' || !caller.mayManageStaff) return { ok: false, reason: 'staff_account' }
  }
  if (target.whitelabelAdmin) return { ok: false, reason: 'whitelabel_admin' }
  if (caller.kind === 'agent' && !target.inCallerDownline) return { ok: false, reason: 'not_own_player' }
  return { ok: true }
}

const normalTenant = (value: unknown): string =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : 'default'

/** The caller, as buildAuthContext and buildGraphqlContext describe it. */
export function callerFromContext(ctx: any): TargetCaller {
  const isAgent = ctx?.user?.type === 'agent'
  return {
    kind: isAgent ? 'agent' : 'admin',
    platformAdmin: !isAgent && isPlatformAdmin(ctx),
    // A Super Admin working inside a whitelabel acts there; everyone else in the tenant of its session.
    tenant: normalTenant(getEffectiveTenantForDirector(ctx) ?? ctx?.tenant ?? ctx?.whitelabel?.id),
    mayManageStaff: !isAgent && hasPermission(ctx?.permissions ?? [], 'security.support-admins', 'update'),
  }
}

/** The facts decideUserTarget needs about an account, read by id. A class so DB-free tests can replace it. */
export class UserTargetReader {
  async read(userId: number): Promise<Omit<TargetAccount, 'inCallerDownline'> | null> {
    const { db } = await import('@src/db/client.js')
    const { users, userRoles, roles } = await import('@src/db/schema.js')
    const { and, eq } = await import('drizzle-orm')
    const [row] = await db.select({ tenant: users.tenant }).from(users).where(eq(users.id, userId)).limit(1)
    if (!row) return null
    const tenant = normalTenant(row.tenant)
    const held = await db
      .select({ name: roles.name, isWhitelabelAdmin: roles.isWhitelabelAdmin })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(eq(userRoles.userId, userId), eq(userRoles.tenant, tenant), eq(roles.tenant, tenant)))
    const roleNames = held.map((r) => String(r.name))
    let platformAccount = false
    if (tenant === 'default' && roleNames.length > 0) {
      platformAccount = roleNames.some(isSuperAdminRoleName)
      if (!platformAccount) {
        const { getUserPermissions } = await import('@src/repos/rbac/rbacRepo.js')
        platformAccount = (await getUserPermissions(userId, 'default')).some((p) => p.domain === 'all' && p.action === '*')
      }
    }
    const whitelabelAdmin = held.some((r) => isWhitelabelAdminRole({ name: String(r.name), isWhitelabelAdmin: r.isWhitelabelAdmin }))
    return { tenant, roles: roleNames, platformAccount, whitelabelAdmin }
  }
}

/**
 * Throws unless the signed-in caller may act on this account. Call it as soon as the id is parsed, before anything
 * is read or written for it. It runs the agent subtree check too (PlayerAuthService.validateAgentPlayerAccess, with
 * its own message), first and without reading the account, so an agent learns nothing about an id outside its
 * subtree. `action` completes "permission to <action> this user".
 */
export async function assertCanActOnUser(ctx: any, userId: number, action: string, scope: UserTargetScope = 'player'): Promise<void> {
  if (!ctx?.user) throw new Error('Unauthorized: authentication required')
  const caller = callerFromContext(ctx)
  if (caller.platformAdmin) return

  if (caller.kind === 'agent') {
    const { PlayerAuthService } = await import('@src/domains/players/services/PlayerAuthService.js')
    await new PlayerAuthService().validateAgentPlayerAccess(ctx, userId, action)
  }

  const account = await new UserTargetReader().read(userId)
  const decision = decideUserTarget(
    caller,
    account ? { ...account, inCallerDownline: caller.kind === 'agent' } : null,
    scope
  )
  if (decision.ok) return
  // Another tenant's account is answered exactly like one that does not exist.
  if (decision.reason === 'not_found' || decision.reason === 'other_tenant') throw new Error('User not found')
  if (decision.reason === 'whitelabel_admin') throw new Error(`Forbidden: only a Super Admin can ${action} a Whitelabel Admin`)
  throw new Error(`Forbidden: insufficient permissions to ${action} this user`)
}
