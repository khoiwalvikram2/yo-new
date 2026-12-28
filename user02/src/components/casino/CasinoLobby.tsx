import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Search, X } from 'lucide-react'
import { getCasinoProviders } from '@/lib/api/user'
import LobbyGameGrid from './LobbyGameGrid'
import LobbyLineTabs from './LobbyLineTabs'
import LobbyShelves from './LobbyShelves'
import ProviderFilterDrawer from './ProviderFilterDrawer'
import ProviderPills from './ProviderPills'
import { ALL_TAB, LIKED_TAB, RECENT_TAB, pickTab, providersArgs, type LobbyKind, type LobbyTab } from './lobbyGrid'
import { useLobbyCatalogue } from './useLobbyCatalogue'
import { useLobbySearch } from './useLobbySearch'
import { useLobbyTabParam } from './useLobbyTabParam'
import { useProvidersParam } from './useProvidersParam'
import { useUserGameLists } from './useUserGameLists'

type Provider = { name: string; slug: string }

const toProviders = (data: unknown): Provider[] =>
  (Array.isArray(data) ? data : [])
    .map(entry => ({ name: String((entry as { name?: unknown })?.name ?? '').trim(), slug: String((entry as { slug?: unknown })?.slug ?? '') }))
    .filter(provider => provider.name)

/**
 * The Casino (kind "live") and Slots lobby, "D · Tabs + Grid" (owner 2026-12-28; mockup D on the design canvas): the
 * title with search, sticky line tabs (All, the admin's categories with games, then Recently played and Liked for a
 * signed-in player), one line of provider pills (a drawer button on phones), and a game grid with Load more. All lists
 * each category as its own section, as before D (owner 2026-12-28); a category tab is its grid. The tab is ?cat=, the
 * providers ?providers= and the search ?q=. No hero and no rail: the games come first. Phones have no title row: the
 * search is a field in the provider line, after the drawer button (owner 2026-12-28).
 */
export default function CasinoLobby({ kind }: { kind: LobbyKind }) {
  const { t } = useTranslation()
  const [providers, setProviders] = useProvidersParam()
  const [cat, setCat] = useLobbyTabParam()
  const ownTab = cat === null || cat === ALL_TAB || cat === RECENT_TAB || cat === LIKED_TAB
  // The provider filter may empty the tab the player is on: that tab stays, with the "no games from these providers"
  // panel. Without a filter an empty category is simply no tab.
  const catalogue = useLobbyCatalogue(kind, providers, !ownTab && providers.length > 0 ? cat : null)
  const lists = useUserGameLists(kind)
  const search = useLobbySearch(kind, providers)
  const [providerList, setProviderList] = useState<Provider[]>([])
  const [providersLoaded, setProvidersLoaded] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const providersFor = useRef<LobbyKind | null>(null)

  useEffect(() => {
    if (providersFor.current === kind) return
    providersFor.current = kind
    let live = true
    getCasinoProviders(providersArgs(kind)).then(
      res => { if (live) { setProviderList(toProviders(res?.data)); setProvidersLoaded(true) } },
      () => { if (live) { setProviderList([]); setProvidersLoaded(true) } },
    )
    return () => { live = false; providersFor.current = null }
  }, [kind])

  const tabs: LobbyTab[] = catalogue.tabs.map(tab => (tab.kind === 'all' ? { ...tab, name: t('casinoLobby.all', { defaultValue: 'All' }) } : tab))
  if (lists.recent.length > 0) tabs.push({ slug: RECENT_TAB, name: t('casinoLobby.recentlyPlayed', { defaultValue: 'Recently played' }), kind: 'recent' })
  if (lists.liked.length > 0) tabs.push({ slug: LIKED_TAB, name: t('casinoLobby.liked', { defaultValue: 'Liked' }), kind: 'liked' })
  const current = pickTab(tabs, cat)
  const userTab = cat === RECENT_TAB || cat === LIKED_TAB
  // A ?cat= link to a tab that has not loaded yet waits on skeletons instead of flashing All.
  const waiting = cat !== null && current !== cat && (userTab ? !lists.ready : !ownTab && !catalogue.tabsReady)
  const onUserTab = current === RECENT_TAB || current === LIKED_TAB || (waiting && userTab)

  const closeSearch = () => search.clear()
  const mainId = kind === 'live' ? 'casino-main' : 'slots-main'
  const selectTab = (slug: string) => {
    setCat(slug)
    closeSearch()
    // See All far down the rows, or a tab in the sticky strip: the new tab opens at the top of the lobby.
    const main = document.getElementById(mainId)
    if (main && main.getBoundingClientRect().top < 0) main.scrollIntoView({ block: 'start' })
  }
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Escape') closeSearch() }

  // One field, drawn twice: in the title row on desktop and in the provider line on phones (CSS shows one of them).
  const searchField = (className: string, placeholder: string) => (
    <div className={className}>
      <Search aria-hidden="true" />
      <input
        value={search.query}
        onChange={event => search.setQuery(event.target.value)}
        onKeyDown={onSearchKey}
        placeholder={placeholder}
        aria-label={t('common.search')}
        autoComplete="off"
      />
      {search.query.length > 0 && (
        <button type="button" className="nova-lobby-search-clear" aria-label={t('casinoLobby.clearSearch', { defaultValue: 'Clear search' })} onClick={closeSearch}>
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  )

  const panel = (strong: string, hint: string, action?: { label: string; onClick: () => void; primary?: boolean }, error = false) => (
    <div className={`nova-lobby-panel${error ? ' is-error' : ''}`} role={error ? 'alert' : undefined}>
      <strong>{strong}</strong>
      <p>{hint}</p>
      {action && <button type="button" className={`nova-lobby-btn${action.primary ? ' is-primary' : ''}`} onClick={action.onClick}>{action.label}</button>}
    </div>
  )

  let body
  if (search.active) {
    body = (
      <section className="nova-lobby-results" aria-labelledby="nova-lobby-search-title">
        <header className="nova-lobby-results-head">
          <h2 id="nova-lobby-search-title">{t('casinoLobby.searchResults', { defaultValue: 'Search results' })}</h2>
          {search.status === 'ready' && search.total !== null && <span className="nova-lobby-count">{search.total.toLocaleString()}</span>}
          <button type="button" className="nova-lobby-link" onClick={closeSearch}>{t('common.clear')}</button>
        </header>
        {search.status === 'error'
          ? panel(t('casinoLobby.loadError', { defaultValue: 'Games could not be loaded.' }), t('casinoLobby.loadErrorHint', { defaultValue: 'Check your connection and try again.' }), { label: t('nova.tryAgain'), onClick: search.retry, primary: true }, true)
          : search.status === 'ready' && search.results.length === 0
            ? panel(t('casinoLobby.noResults', { defaultValue: 'No games found' }), t('casinoLobby.noResultsHint', { defaultValue: 'Try another name or provider, or browse the categories below.' }))
            : <LobbyGameGrid items={search.results} loading={search.status !== 'ready'} hasMore={search.hasMore} loadingMore={search.loadingMore} onLoadMore={search.loadMore} />}
      </section>
    )
  } else if (current === RECENT_TAB || current === LIKED_TAB) {
    body = <LobbyGameGrid items={current === RECENT_TAB ? lists.recent : lists.liked} loading={false} hasMore={false} loadingMore={false} onLoadMore={() => {}} onLike={lists.toggleLike} />
  } else if (catalogue.status === 'error' && !waiting) {
    body = panel(t('casinoLobby.loadError', { defaultValue: 'Games could not be loaded.' }), t('casinoLobby.loadErrorHint', { defaultValue: 'Check your connection and try again.' }), { label: t('nova.tryAgain'), onClick: catalogue.retry, primary: true }, true)
  } else if (current === ALL_TAB && !waiting && (catalogue.sections.length > 0 || !catalogue.tabsReady)) {
    body = (
      <LobbyShelves
        sections={catalogue.sections.map(section => ({ slug: section.slug, name: section.name, items: catalogue.shelves[section.slug]?.items ?? [] }))}
        loading={!catalogue.tabsReady}
        onSeeAll={selectTab}
      />
    )
  } else {
    const shelf = waiting ? undefined : catalogue.shelves[current]
    body = shelf && shelf.items.length === 0
      ? providers.length > 0
        ? panel(t('casinoLobby.noProviderGames', { defaultValue: 'No games from these providers' }), t('casinoLobby.noProviderGamesHint', { defaultValue: 'Pick other providers or clear the filter.' }), { label: t('casinoLobby.clearProviders', { defaultValue: 'Clear providers' }), onClick: () => setProviders([]) })
        : panel(t('casinoLobby.noGames', { defaultValue: 'No games are available right now' }), t('casinoLobby.noGamesHint', { defaultValue: 'Please check again later.' }))
      : <LobbyGameGrid items={shelf?.items ?? []} loading={!shelf} hasMore={shelf?.hasMore ?? false} loadingMore={shelf?.loadingMore ?? false} onLoadMore={() => catalogue.loadMore(current)} />
  }

  return (
    <div className="nova-ex-grid nova-lobby">
      {/* The ids carry each page's watermark art (page-watermarks.css). */}
      <div id={mainId} className="nova-lobby-main">
        <div className="nova-lobby-head">
          <h1 className="nova-lobby-title">{t(kind === 'live' ? 'nav.casino' : 'nav.slots')}</h1>
          {searchField('nova-lobby-search', kind === 'slots'
            ? t('casinoLobby.searchSlots', { defaultValue: 'Search slots or providers…' })
            : t('casinoLobby.searchGames', { defaultValue: 'Search games or providers…' }))}
        </div>
        <LobbyLineTabs tabs={tabs} active={current} onSelect={selectTab} loading={!catalogue.tabsReady} label={t('casinoLobby.categories', { defaultValue: 'Game categories' })} />
        <div className="nova-lobby-filters">
          {!onUserTab && (
            <ProviderPills
              providers={providerList.map(provider => provider.name)}
              selected={providers}
              onChange={setProviders}
              onOpenDrawer={() => setDrawerOpen(open => !open)}
              drawerOpen={drawerOpen}
              disabled={providersLoaded && providerList.length === 0 && providers.length === 0}
            />
          )}
          {searchField('nova-lobby-search is-row', kind === 'slots'
            ? t('casinoLobby.searchSlotsShort', { defaultValue: 'Search slots' })
            : t('casinoLobby.searchGamesShort', { defaultValue: 'Search games' }))}
        </div>
        {body}
      </div>
      <ProviderFilterDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        providers={providerList}
        loading={!providersLoaded}
        selectedProviders={providers}
        onSelectProviders={setProviders}
        isMobile
      />
    </div>
  )
}
