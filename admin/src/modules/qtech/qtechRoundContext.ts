import { createContext, useContext } from 'react'
import { useAuthStore } from '@/shared/core/authStore'
import { canViewQtech } from './qtechModel'
import { canResolveQtech } from './qtechResolveModel'

export interface QtechRoundTarget {
  playerId: string
  roundId: string
}

export type OpenQtechRound = (target: QtechRoundTarget) => void

/** Set by QtechRoundHost: asks it to open a round in its drawer. */
export const QtechRoundContext = createContext<OpenQtechRound | null>(null)

/** Opens a round in the host's drawer; null outside a host. */
export function useOpenQtechRound(): OpenQtechRound | null {
  return useContext(QtechRoundContext)
}

/** Whether the signed-in admin or agent may read QTech's reports (the server decides; this hides the entry). */
export function useCanViewQtech(): boolean {
  const permissions = useAuthStore((state) => state.permissions)
  const agent = useAuthStore((state) => state.agent)
  return canViewQtech({ isAgent: Boolean(agent), agentAllowedDomains: agent?.allowedDomains, permissions })
}

/** Whether the signed-in user may settle or void a QTech round by hand: the Super Admin only (the server decides). */
export function useCanResolveQtech(): boolean {
  const permissions = useAuthStore((state) => state.permissions)
  const agent = useAuthStore((state) => state.agent)
  return canResolveQtech({ isAgent: Boolean(agent), permissions })
}
