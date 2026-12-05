import { useUIStore } from '@/shared/core/uiStore'
import { useAuthStore } from '@/shared/core/authStore'
import { useWhitelabels, useCurrentWhitelabel } from '@/shared/core/useWhitelabels'
import { canSeeAllWhitelabels } from '@/shared/core/platformScope'

/** Where the dashboard's figures come from: one whitelabel (its name), or, for a super admin in core mode, all of
 *  them (`platformWide`). A director gets its own whitelabel's figures from the server, so it sees that name. */
export function useDashboardScope(): { scope: string; platformWide: boolean } {
  const directorMode = useUIStore((s) => s.directorMode)
  const selectedWhitelabelId = useUIStore((s) => s.selectedWhitelabelId)
  const roles = useAuthStore((s) => s.roles) || []
  const { whitelabels } = useWhitelabels()
  const { whitelabel: currentWhitelabel } = useCurrentWhitelabel()

  const superAdmin = canSeeAllWhitelabels(roles)
  const platformWide = superAdmin && directorMode === 'core'
  const scope = platformWide
    ? 'All whitelabels'
    : superAdmin && directorMode === 'whitelabel' && selectedWhitelabelId
      ? whitelabels.find((w) => w.id === selectedWhitelabelId)?.name || 'Selected whitelabel'
      : currentWhitelabel?.name || ''
  return { scope, platformWide }
}
