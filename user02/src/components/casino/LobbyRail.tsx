import { Filter, LayoutGrid } from 'lucide-react'
import CategoryGlyph from './CategoryGlyph'
import { ALL_TAB, type LobbyCategory } from './lobbyModel'

type Props = {
  tabs: LobbyCategory[]
  active: string
  onSelect: (id: string) => void
  label: string
  /** The categories or counts are not known yet: the rail shows placeholders only. */
  loading?: boolean
  providersLabel: string
  providerCount: number
  providersOpen: boolean
  /** Opens the provider filter; absent when the page has no filter. */
  onProviders?: () => void
  providersDisabled?: boolean
}

/** The Featured Lounge's slim icon rail (owner 2026-12-05, mockup C): the lobby's category tabs as a sticky column at
 *  801px and up, where the sports rail would be; phones keep the strip (LobbyTabs). Same tabs, active tab and counts. */
export default function LobbyRail({ tabs, active, onSelect, label, loading = false, providersLabel, providerCount, providersOpen, onProviders, providersDisabled }: Props) {
  return <nav className="nova-lobby-rail" aria-label={label} aria-busy={loading || undefined}>
    {loading
      ? Array.from({ length: 7 }, (_, index) => <span key={index} className="nova-lobby-rail-skeleton" aria-hidden="true" />)
      : tabs.map(tab => <button
        key={tab.id}
        type="button"
        data-tab={tab.id}
        className={tab.id === active ? 'active' : undefined}
        aria-pressed={tab.id === active}
        title={tab.count === null ? tab.name : `${tab.name} · ${tab.count.toLocaleString()}`}
        onClick={() => onSelect(tab.id)}
      >
        <span className="nova-lobby-rail-icon" aria-hidden="true">
          {tab.id === ALL_TAB ? <LayoutGrid aria-hidden="true" /> : <CategoryGlyph name={tab.name} iconData={tab.iconData} />}
        </span>
        <span className="nova-lobby-rail-name">{tab.name}</span>
      </button>)}
    {onProviders && <button type="button" className="nova-lobby-rail-providers" onClick={onProviders} disabled={providersDisabled} aria-haspopup="dialog" aria-expanded={providersOpen}>
      <span className="nova-lobby-rail-icon" aria-hidden="true"><Filter aria-hidden="true" /></span>
      <span className="nova-lobby-rail-name">{providersLabel}</span>
      {providerCount > 0 && <b>{providerCount}</b>}
    </button>}
  </nav>
}
