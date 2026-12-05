import { useEffect } from 'react'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { badgeService, useBadgeStore } from '@/shared/services/badgeService'

/** Badge polling for non-agents, as the classic shell does it. The counts belong to one scope (whitelabel and
 *  mode): when that changes, or on sign-out, they are dropped and asked for again, so none is shown for the
 *  wrong scope. */
export function useBadgePolling() {
  const isAgent = useAuthStore((s) => s.isAgent())
  const tenant = useUIStore((s) => s.tenant)
  const directorMode = useUIStore((s) => s.directorMode)
  const selected = useUIStore((s) => s.selectedWhitelabelId)
  useEffect(() => {
    if (isAgent) return
    const deferred = setTimeout(() => badgeService.startPolling(), 500)
    return () => {
      clearTimeout(deferred)
      badgeService.stopPolling()
      useBadgeStore.getState().reset()
    }
  }, [isAgent, tenant, directorMode, selected])
}
