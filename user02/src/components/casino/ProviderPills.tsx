import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'

type Props = {
  providers: string[]
  selected: string[]
  onChange: (next: string[]) => void
  onOpenDrawer: () => void
  drawerOpen: boolean
  disabled: boolean
}

/**
 * The lobby's provider filter (owner 2026-12-28): on desktop one line of toggle pills that scrolls sideways, "All
 * providers" first (pressed when none is picked, and it clears the pick); on phones one button that opens the
 * provider drawer and names the count. A provider picked by a link but missing from the list still gets its pill.
 */
export default function ProviderPills({ providers, selected, onChange, onOpenDrawer, drawerOpen, disabled }: Props) {
  const { t } = useTranslation()
  const label = t('casinoLobby.providers', { defaultValue: 'Providers' })
  const allLabel = t('casinoLobby.allProviders', { defaultValue: 'All providers' })
  const names = [...selected.filter(name => !providers.includes(name)), ...providers]
  const none = selected.length === 0
  const toggle = (name: string) => onChange(selected.includes(name) ? selected.filter(item => item !== name) : [...selected, name])
  return (
    <div className="nova-lobby-providers">
      <div className="nova-lobby-pills" role="group" aria-label={label}>
        <span className="nova-lobby-pills-label">{label}</span>
        <button type="button" aria-pressed={none} className={none ? 'active' : undefined} disabled={disabled} onClick={() => onChange([])}>{allLabel}</button>
        {names.map(name => {
          const on = selected.includes(name)
          return <button key={name} type="button" aria-pressed={on} className={on ? 'active' : undefined} disabled={disabled} onClick={() => toggle(name)}>{name}</button>
        })}
      </div>
      <button type="button" className="nova-lobby-filter-btn" aria-haspopup="dialog" aria-expanded={drawerOpen} disabled={disabled} onClick={onOpenDrawer}>
        <span>{none ? allLabel : t('casinoLobby.nProviders', { count: selected.length, defaultValue: '{{count}} providers' })}</span>
        <ChevronDown aria-hidden="true" />
      </button>
    </div>
  )
}
