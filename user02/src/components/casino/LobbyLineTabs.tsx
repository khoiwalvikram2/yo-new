import type { LobbyTab } from './lobbyGrid'

type Props = {
  tabs: LobbyTab[]
  active: string
  onSelect: (slug: string) => void
  loading: boolean
  label: string
}

const PLACEHOLDERS = 7

/**
 * The lobby's category line tabs (owner 2026-12-28, "D · Tabs + Grid"): text only, the current one in ink over a pink
 * line, the strip sticky under the header and scrolling sideways. Placeholders hold its height while it loads.
 */
export default function LobbyLineTabs({ tabs, active, onSelect, loading, label }: Props) {
  return (
    <div className="nova-lobby-line-tabs" role="tablist" aria-label={label}>
      {loading
        ? Array.from({ length: PLACEHOLDERS }, (_, index) => <span key={index} className="nova-lobby-tab-skeleton" aria-hidden="true" />)
        : tabs.map(tab => (
          <button
            key={tab.slug}
            type="button"
            role="tab"
            data-tab={tab.slug}
            aria-selected={tab.slug === active}
            className={tab.slug === active ? 'active' : undefined}
            onClick={() => onSelect(tab.slug)}
          >
            {tab.name}
          </button>
        ))}
    </div>
  )
}
