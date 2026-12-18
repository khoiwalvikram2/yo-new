/**
 * The role-name predicate that decides platform-wide access.
 *
 * Three copies of this test existed — in `buildAuthContext`, in
 * `getEffectiveTenantForDirector` and in `shouldSkipTenantFiltering` — and a
 * caller matching it is treated as a platform Super Admin: `buildAuthContext`
 * then honours the `X-Admin-Mode` and `X-Whitelabel-ID` headers, letting them
 * operate inside any tenant they name.
 *
 * That makes the *name* a privilege, and nothing validated names. A role editor
 * could create a role called "Supervisor Admin" — which matches, because
 * "supervisor" contains "super" — holding no permissions at all, assign it to
 * themselves, and pass every permission check on the way while gaining the
 * ability to switch tenants. `ensureMayUseRoleName` closes that; this module
 * exists so the predicate it enforces and the predicate the header trusts can
 * never drift apart.
 */
export function isSuperAdminRoleName(roleName: string): boolean {
  const lower = (roleName || '').toLowerCase()
  return (
    roleName === 'Super Admin' ||
    lower === 'super_admin' ||
    (lower.includes('super') && lower.includes('admin'))
  )
}

/** Whether any of a caller's role names grants platform-wide standing. */
export function hasSuperAdminRoleName(roleNames: readonly string[] | undefined | null): boolean {
  return (roleNames ?? []).some(isSuperAdminRoleName)
}

/**
 * Names a whitelabel's administrator role carries in tenants whose `roles.is_whitelabel_admin` flag was never set
 * (createWhitelabel set no flag before 2026-12-17). The same names the CRM surface falls back to.
 */
const WHITELABEL_ADMIN_ROLE_NAMES = ['whitelabel admin', 'whitelabel_admin', 'wl admin']

/**
 * The whitelabel's own administrator role: the flagged one, or one named as such where nothing is flagged. A role
 * that merely mentions "whitelabel" is not it, and a Super Admin name never is.
 */
export function isWhitelabelAdminRole(role: { name: string; isWhitelabelAdmin?: boolean | null }): boolean {
  if (isSuperAdminRoleName(role.name)) return false
  if (role.isWhitelabelAdmin === true) return true
  return WHITELABEL_ADMIN_ROLE_NAMES.includes((role.name || '').trim().toLowerCase())
}
