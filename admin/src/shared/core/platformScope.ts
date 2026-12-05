import { useAuthStore } from './authStore'
import { useUIStore } from './uiStore'

const isSuperAdminRole = (r: string) => {
  const role = r?.toLowerCase() || ''
  return r === 'Super Admin' || role === 'super_admin' || (role.includes('super') && role.includes('admin'))
}

const isDirectorRole = (r: string) => {
  const role = r?.toLowerCase() || ''
  return r === 'Director Admin' || r === 'Director' || role === 'director_admin' || role === 'director admin' || role.includes('director')
}

/** A super admin or director: the roles that can switch between one whitelabel and all of them. */
export function canSeeAllWhitelabels(roles: readonly string[] | null | undefined): boolean {
  const list = roles ?? []
  return list.some(isSuperAdminRole) || list.some(isDirectorRole)
}

/** A super admin or director in core mode looks at all whitelabels at once ("All whitelabels"). */
export function isPlatformWide(roles: readonly string[] | null | undefined, directorMode: 'core' | 'whitelabel'): boolean {
  return directorMode === 'core' && canSeeAllWhitelabels(roles)
}

export function usePlatformWide(): boolean {
  const roles = useAuthStore((s) => s.roles)
  const directorMode = useUIStore((s) => s.directorMode)
  return isPlatformWide(roles, directorMode)
}
