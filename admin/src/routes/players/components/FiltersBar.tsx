import { useCurrency } from '@/shared/core/CurrencyContext'
import { FilterBar } from '@/ui/components/FilterBar'
import { SearchField } from '@/ui/components/SearchField'
import { Select } from '@/ui/components/Select'
import { Combobox } from '@/ui/components/Combobox'
import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply } from '@/ui/components/DateRangePanel'
import { istDayEnd, istDayOf, istDayStart } from '@/ui/components/istDate'

type AgentOption = {
  id: string;
  username?: string | null;
  /** Secondary text, e.g. the agent's level in the hierarchy. */
  description?: string;
};

type FiltersBarProps = {
  query: string
  status: string
  balanceRange: string
  registered: string
  registeredRange?: { from?: string; to?: string }
  onChangeQuery: (v: string) => void
  onChangeStatus: (v: string) => void
  onChangeBalanceRange: (v: string) => void
  onChangeRegistered: (v: string) => void
  onChangeRegisteredRange?: (range: { from?: string; to?: string }) => void
  onClearAll: () => void
  // Agent filter props
  parentType?: string
  agentId?: string
  onChangeAgentId?: (v: string | undefined) => void
  agentsForSelector?: AgentOption[]
  showAgentFilter?: boolean
  // Player type filter (All / Regular / Whitelabel credit) - only when tab is ALL or DIRECT
  showPlayerTypeFilter?: boolean
  playerTypeFilter?: '' | 'REGULAR' | 'WHITELABEL_CREDIT'
  onChangePlayerTypeFilter?: (v: '' | 'REGULAR' | 'WHITELABEL_CREDIT') => void
  className?: string
}

/* The registration filter's periods. The page keeps 'all time' as an empty string; the period field knows it
   as 'all'. The three day-count presets are no longer offered (the field's quick ranges are Today, Yesterday,
   Last week and Last month on every page); they stay listed so the button can still name one in force. */
const REGISTRATION_PRESETS = [
  { value: 'all', label: 'All Time' },
  { value: '7days', label: 'Last 7 days' },
  { value: '30days', label: 'Last 30 days' },
  { value: '90days', label: 'Last 90 days' },
  { value: 'custom', label: 'Custom Range' },
]

export function FiltersBar({
  query, status, balanceRange, registered, registeredRange, onChangeQuery, onChangeStatus,
  onChangeBalanceRange, onChangeRegistered, onChangeRegisteredRange, onClearAll, parentType,
  agentId, onChangeAgentId, agentsForSelector = [], showAgentFilter = false,
  showPlayerTypeFilter = false, playerTypeFilter = '', onChangePlayerTypeFilter, className,
}: FiltersBarProps) {
  const { formatAmount } = useCurrency()
  /* The page holds the range as instants; the field deals in IST days. */
  const from = registeredRange?.from ? istDayOf(registeredRange.from) : ''
  const to = registeredRange?.to ? istDayOf(registeredRange.to) : ''
  const count = [query, status, balanceRange, registered,
    agentId, showPlayerTypeFilter && playerTypeFilter ? playerTypeFilter : null].filter(Boolean).length
  const clearRegistered = () => { onChangeRegistered(''); onChangeRegisteredRange?.({}) }
  /* A range of days is the page's 'custom': the page keeps the range it is handed while that is the period. */
  function applyRegistered(payload: DateRangeApply) {
    if (payload.kind === 'preset') { clearRegistered(); return }
    onChangeRegistered('custom')
    onChangeRegisteredRange?.({ from: istDayStart(payload.from), to: istDayEnd(payload.to) })
  }
  /* The one search, the registration period beside it (the owner wants the period in sight on every page,
     2026-11-18: the field pins itself), and the rest behind Filters once the bar is narrow, as it is in the
     table card's head. */
  return <FilterBar label="Player filters" className={className} activeCount={count} onClearAll={onClearAll}
    search={<SearchField label="Search players" value={query} placeholder="Name, phone, email or ID" onChange={onChangeQuery} />}>
    <Select hideLabel label="Status" value={status} onChange={onChangeStatus} options={[{ value: '', label: 'All statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'suspended', label: 'Suspended' }]} />
    <Select hideLabel label="Balance" value={balanceRange} onChange={onChangeBalanceRange} options={[
      { value: '', label: 'All balances' }, ...['0-100', '100-1000', '1000-10000'].map(value => ({ value, label: value.split('-').map(n => formatAmount(Number(n))).join(' - ') })),
      { value: '10000+', label: formatAmount(10000) + '+' },
    ]} />
    <DateRangeField label="Registration" size="md" presets={REGISTRATION_PRESETS} appliedPreset={registered || 'all'} appliedFrom={from} appliedTo={to}
      onApply={applyRegistered} onReset={clearRegistered} />
    {showAgentFilter && parentType !== 'DIRECT' && <Combobox hideLabel label="Filter by agent" value={agentId || ''} onChange={value => onChangeAgentId?.(value || undefined)} options={agentsForSelector.map(agent => ({ label: agent.username || agent.id, value: agent.id, description: agent.description }))} clearable placeholder="Filter by agent" />}
    {showPlayerTypeFilter && <Select hideLabel label="Player type" value={playerTypeFilter} onChange={value => onChangePlayerTypeFilter?.(value === 'REGULAR' || value === 'WHITELABEL_CREDIT' ? value : '')} options={[{ value: '', label: 'All player types' }, { value: 'REGULAR', label: 'Regular' }, { value: 'WHITELABEL_CREDIT', label: 'Whitelabel credit' }]} />}
  </FilterBar>
}
