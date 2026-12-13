/**
 * Who counts as an admin-panel session. No database access here: buildAuthContext and the login mutation load the
 * rows and ask these.
 *
 * The player API (user-backend) signs its tokens with the same JWT_SECRET, and players live in the same `users`
 * table as staff. So a verified signature says nothing about who the caller is: a player's token used to fall into
 * the admin flow and, being active with a matching token_version, became `ctx.user` (with no permissions, which every
 * resolver that checks only for a session accepted). And the role names were read from the token, so a token naming
 * itself "Super Admin" was one, and a role merely named like it inside a whitelabel tenant unlocked director mode.
 *
 * The rules, in order:
 *   - the token must be one this backend mints for the admin panel (classifyToken);
 *   - the account must exist, be active and carry the current token version;
 *   - its roles are read from user_roles in its own tenant on every request, never from the token, and it must hold
 *     at least one: an account with no role is a player, not staff (memory: staff are not players);
 *   - a role named like Super Admin counts only in the platform tenant `default` (effectiveRoleNames).
 */
import { isSuperAdminRoleName } from '@src/domains/common/roleNames.js'

export type TokenKind = 'admin' | 'agent' | 'crm' | 'unsupported'

/**
 * Which principal a verified token claims to be.
 *
 * - `type: 'admin'`: minted by the login mutation.
 * - no `type`: an admin token minted before the type was added. Still honoured, so the deploy signs nobody out; the
 *   account behind it is checked like any other. The player API's tokens carry no type either, but always carry
 *   `userId` (user-backend authService.signToken: `{ sub, userId, tenant, v }`), which no admin token ever did.
 * - `type: 'agent'` with its agent id: minted by agentLogin.
 * - `type: 'crm'`: a CRM session, resolved by buildCrmAuthContext instead.
 * - anything else is no session here.
 */
export function classifyToken(payload: unknown): TokenKind {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return 'unsupported'
  const p = payload as { type?: unknown; agentId?: unknown; userId?: unknown }
  if (p.type === 'crm') return 'crm'
  if (p.type === 'agent') return typeof p.agentId === 'string' && p.agentId !== '' ? 'agent' : 'unsupported'
  if (p.type === 'admin') return 'admin'
  if (p.type === undefined) return 'userId' in p ? 'unsupported' : 'admin'
  return 'unsupported'
}

/**
 * The role names that count for an account. Super Admin is a platform role and only exists in the `default`
 * tenant. A role that is merely named like it inside a whitelabel tenant (a platform administrator working in
 * director mode may create one there) is ignored, so it cannot unlock platform-wide powers: director mode, the
 * X-Admin-Mode header, and the many checks that decide Super Admin from `ctx.user.roles`.
 */
export function effectiveRoleNames(homeTenant: string, roles: readonly string[]): string[] {
  return homeTenant === 'default' ? [...roles] : roles.filter((role) => !isSuperAdminRoleName(role))
}

export type AdminSessionDecision =
  | { ok: true }
  | { ok: false; reason: 'user_missing' | 'not_active' | 'stale_token' | 'no_admin_role' }

/**
 * Whether an admin token still names a working session. `state` is the users row (null when it is gone) and `roles`
 * the account's effective role names, read from the database.
 */
export function decideAdminSession(input: {
  tokenVersionClaim: unknown
  state: { status: string; tokenVersion: number } | null
  roles: readonly string[]
}): AdminSessionDecision {
  if (!input.state) return { ok: false, reason: 'user_missing' }
  if (input.state.status !== 'active') return { ok: false, reason: 'not_active' }
  // A token minted before admin tokens carried a version has no `v` and counts as version 0.
  if (Number(input.tokenVersionClaim ?? 0) !== (Number(input.state.tokenVersion) || 0)) return { ok: false, reason: 'stale_token' }
  if (input.roles.length === 0) return { ok: false, reason: 'no_admin_role' }
  return { ok: true }
}
