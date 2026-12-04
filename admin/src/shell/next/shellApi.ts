import { createContext, useContext } from 'react'

/** What the new shell offers its parts: the sidebar toggle and the ⌘K search. */
export interface NextShellApi {
  /** the sidebar is shown (wide screens) or the drawer is open (under 1024px) */
  sidebarOpen: boolean
  toggleSidebar: () => void
  /** opens the ⌘K search */
  openSearch: () => void
}

export const NextShellContext = createContext<NextShellApi | null>(null)

export function useNextShell(): NextShellApi {
  const api = useContext(NextShellContext)
  if (!api) throw new Error('useNextShell is used outside NextShell')
  return api
}
