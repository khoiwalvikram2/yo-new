import { useLocation, useNavigate } from 'react-router-dom'
import { ALL_TAB } from './lobbyGrid'

/**
 * The lobby's tab, kept in ?cat=<slug>. Writing replaces the history entry and keeps the other params (?providers=,
 * ?q=); All is the default, so it clears ?cat= instead of writing "all".
 */
export function useLobbyTabParam(): readonly [string | null, (slug: string) => void] {
  const location = useLocation()
  const navigate = useNavigate()
  const cat = new URLSearchParams(location.search).get('cat') || null
  const setCat = (slug: string) => {
    const params = new URLSearchParams(location.search)
    if (slug === ALL_TAB) params.delete('cat')
    else params.set('cat', slug)
    const search = params.toString()
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true })
  }
  return [cat, setCat] as const
}
