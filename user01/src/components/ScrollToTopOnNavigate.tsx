import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

type Place = { pathname: string; search: string; hash: string }

/**
 * Whether a navigation should open at the top of the page (owner 2026-12-18).
 * - A new link (PUSH) starts at the top, also on the same path with a new query (sidebar sport links).
 * - A replace that only rewrites the query or hash keeps the place: list filters (casino providers, sports league,
 *   statements, My Bets tabs) change the URL in place. A replace to another page (a redirect) or to the very same URL
 *   (the open page's link clicked again) starts at the top.
 * - Back and forward (POP) are the browser's: it puts the reader back where they were.
 */
export function shouldScrollToTop(before: Place, after: Place, type: string): boolean {
  if (type === 'POP') return false
  if (type === 'PUSH') return true
  return before.pathname !== after.pathname || (before.search === after.search && before.hash === after.hash)
}

/**
 * Every page opens at its top. The window is the player site's scroller and a client-side navigation kept the old
 * position, so "Sports" clicked in the home footer opened the sports page at its footer. A link to a section
 * (/terms#responsible) opens at that section when it is on the page.
 */
export default function ScrollToTopOnNavigate() {
  const location = useLocation()
  const type = useNavigationType()
  const previous = useRef(location)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = location
    if (before.key === location.key || !shouldScrollToTop(before, location, type)) return
    const section = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null
    if (section) section.scrollIntoView({ block: 'start' })
    else window.scrollTo(0, 0)
  }, [location, type])
  return null
}
