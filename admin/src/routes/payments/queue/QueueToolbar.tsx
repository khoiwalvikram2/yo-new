import type { ReactNode } from 'react'
import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply } from '@/ui/components/DateRangePanel'
import { SearchField } from '@/ui/components/SearchField'
import { Tabs } from '@/ui/components/Tabs'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON, type DashIconKey } from '@/ui/duotone/meanings'
import { statusFromTab, statusTab, type QueueStatusTab } from '../queueModel'
import styles from './queue.module.css'

/** Each status tab's icon (pay.js TICON), in neutral ink like the dashboard's tabs. */
const TAB_ICON: Readonly<Record<string, DashIconKey>> = {
  PENDING: 'hourglass',
  PROCESSING: 'send',
  COMPLETED: 'verified',
  APPROVED: 'verified',
  FAILED: 'close',
  REJECTED: 'close',
  CANCELLED: 'close',
  ALL: 'history',
}

export interface QueueRange { from?: string; to?: string }
export type QueuePreset = 'all' | 'today' | 'yesterday' | 'last7days' | 'last30days' | 'custom'

const DATE_PRESETS: ReadonlyArray<{ value: QueuePreset; label: string }> = [
  { value: 'all', label: 'All dates' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7days', label: 'Last 7 days' },
  { value: 'last30days', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
]

/** The date filter, with the page model's own preset arithmetic (IST calendar days; Pending opens on every date). */
export function QueueDateField({ status, range, onChange, rangeFor, presetOf, defaultRange }: {
  status: string
  range: QueueRange
  onChange: (range: QueueRange) => void
  rangeFor: (preset: QueuePreset) => QueueRange | null
  presetOf: (range: QueueRange) => QueuePreset
  defaultRange: (status: string) => QueueRange
}) {
  const applied = presetOf(range)
  const apply = (payload: DateRangeApply) => {
    if (payload.kind === 'custom') { onChange({ from: payload.from, to: payload.to }); return }
    const next = rangeFor(payload.preset as QueuePreset)
    if (next) onChange(next)
  }
  return (
    <DateRangeField
      label="Date"
      size="md"
      presets={DATE_PRESETS}
      appliedPreset={applied}
      valueLabel={applied === 'custom' ? undefined : DATE_PRESETS.find((preset) => preset.value === applied)?.label}
      showAppliedRange
      appliedFrom={range.from}
      appliedTo={range.to}
      onApply={apply}
      onReset={() => onChange(defaultRange(status))}
    />
  )
}

/** The row under the strip (pay.js tabsRow()): the status tabs, then search and filters on the right. */
export function QueueToolbar({ label, idPrefix, tabs, status, pendingCount, onStatus, query, onQuery, searchLabel, placeholder, filters, onClearAll }: {
  label: string
  idPrefix: string
  tabs: readonly QueueStatusTab[]
  status: string
  pendingCount?: number
  onStatus: (status: string) => void
  query: string
  onQuery: (query: string) => void
  searchLabel: string
  placeholder: string
  /** The method and date fields. */
  filters: ReactNode
  /** Shown while a filter is not at its default. */
  onClearAll?: () => void
}) {
  const items = tabs.map((tab) => ({
    ...tab,
    icon: <DuoIcon name={DASH_ICON[TAB_ICON[tab.value] ?? 'history']} size={18} />,
    ...(tab.value === 'PENDING' && pendingCount ? { count: pendingCount } : {}),
  }))
  return (
    <div className={styles.toolbar}>
      <div className={styles.tabs}>
        <Tabs label={label} idPrefix={idPrefix} value={statusTab(status)} items={items} onChange={(tab) => onStatus(statusFromTab(tab))} />
      </div>
      <div className={styles.filters}>
        <SearchField className={styles.search} label={searchLabel} placeholder={placeholder} value={query} onChange={onQuery}
          icon={<DuoIcon name={DASH_ICON.search} size={16} />} />
        {filters}
        {onClearAll ? <button type="button" className={styles.clear} onClick={onClearAll}>Clear all</button> : null}
      </div>
    </div>
  )
}
