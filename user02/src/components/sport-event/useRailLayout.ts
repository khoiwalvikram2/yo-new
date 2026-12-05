import { useEffect, useState } from 'react'

const RAIL_QUERY = '(min-width: 801px)'
/** Where the event page shows its side column (nova-sports-event.css hides it below 1280px). */
const DOCK_QUERY = '(min-width: 1280px)'

function useMediaMatch(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia(query).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const sync = () => setMatches(list.matches)
    sync()
    list.addEventListener?.('change', sync)
    return () => list.removeEventListener?.('change', sync)
  }, [query])
  return matches
}

/** True where the shell shows the utility rail and its right-hand drawers (801px and up). */
export function useRailLayout() {
  return useMediaMatch(RAIL_QUERY)
}

/**
 * True where the event page docks the bet slip in its side column, always open (Trader Desk, owner 2026-12-05:
 * "slip always open"; 1280px and up). Between 801px and 1279px the slip is a rail drawer, on phones a bottom sheet.
 */
export function useSlipDock() {
  return useMediaMatch(DOCK_QUERY)
}
