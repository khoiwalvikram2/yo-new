import { useAuthStore } from './authStore'
import { useUIStore } from './uiStore'

const isSuperAdminRole = (r: string) => {
  const role = r?.toLowerCase() || ''
  return r === 'Super Admin' || role === 'super_admin' || (role.includes('super') && role.includes('admin'))
}

/** A super admin: the one role that can switch between one whitelabel and all of them. The server reads all
 *  whitelabels for a super admin in core mode only (`shouldSkipTenantFiltering`); every other role, a director
 *  included, gets its own whitelabel's figures whatever mode the store holds. */
export function canSeeAllWhitelabels(roles: readonly string[] | null | undefined): boolean {
  return (roles ?? []).some(isSuperAdminRole)
}

/** A super admin in core mode looks at all whitelabels at once ("All whitelabels"). */
export function isPlatformWide(roles: readonly string[] | null | undefined, directorMode: 'core' | 'whitelabel'): boolean {
  return directorMode === 'core' && canSeeAllWhitelabels(roles)
}

export function usePlatformWide(): boolean {
  const roles = useAuthStore((s) => s.roles)
  const directorMode = useUIStore((s) => s.directorMode)
  return isPlatformWide(roles, directorMode)
}
