import { useUIStore } from '@/shared/core/uiStore'
import { useAuthStore } from '@/shared/core/authStore'
import { useWhitelabels, useCurrentWhitelabel } from '@/shared/core/useWhitelabels'

const isSuperAdminRole = (r: string) => {
  const role = r?.toLowerCase() || ''
  return r === 'Super Admin' || role === 'super_admin' || (role.includes('super') && role.includes('admin'))
}

const isDirectorRole = (r: string) => {
  const role = r?.toLowerCase() || ''
  return r === 'Director Admin' || r === 'Director' || role === 'director_admin' || role === 'director admin' || role.includes('director')
}

/** Where the dashboard's figures come from: one whitelabel (its name), or, for a super admin or director in
 *  core mode, all of them (`platformWide`). */
export function useDashboardScope(): { scope: string; platformWide: boolean } {
  const directorMode = useUIStore((s) => s.directorMode)
  const selectedWhitelabelId = useUIStore((s) => s.selectedWhitelabelId)
  const roles = useAuthStore((s) => s.roles) || []
  const { whitelabels } = useWhitelabels()
  const { whitelabel: currentWhitelabel } = useCurrentWhitelabel()

  const director = roles.some(isSuperAdminRole) || roles.some(isDirectorRole)
  const platformWide = director && directorMode === 'core'
  const scope = platformWide
    ? 'All whitelabels'
    : director && directorMode === 'whitelabel' && selectedWhitelabelId
      ? whitelabels.find((w) => w.id === selectedWhitelabelId)?.name || 'Selected whitelabel'
      : currentWhitelabel?.name || ''
  return { scope, platformWide }
}
