import type { ReactNode } from 'react'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { useDashboardStore, type DateRangePreset } from '@/state/dashboardStore'
import { periodName, rangeText } from './homeModel'
import styles from './DashboardHome.module.css'

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'last7days', label: '7 days' },
  { value: 'last30days', label: '30 days' },
] as const
const OFFERED: readonly string[] = PERIODS.map((p) => p.value)

/** The dashboard's tab row (the owner's Underline pick of 2026-12-16): `tabs` on the left and, unless `period={false}`
 *  (the Overview, which keeps its period in its Performance zone), the period control at the row's right end. */
export function DashboardHead({ tabs, period = true }: { tabs?: ReactNode; period?: boolean }) {
  const range = useDashboardStore((s) => s.filters.dateRange)
  const setPreset = useDashboardStore((s) => s.setDateRangePreset)
  if (!tabs && !period) return null
  // A stored period the control has no button for (a custom range from before) has no button here: name it.
  const applied = OFFERED.includes(range.preset) ? null : range.preset === 'custom' ? rangeText(range) : `${periodName(range.preset, range)} · ${rangeText(range)}`

  return (
    <div className={styles.controls}>
      {tabs ? <div className={styles.tabs}>{tabs}</div> : null}
      {period ? (
        <div className={styles.period}>
          {applied ? <span className={styles.applied}>{applied}</span> : null}
          <SegmentedControl<string>
            label="Period"
            value={range.preset}
            options={PERIODS}
            onChange={(value) => setPreset(value as DateRangePreset)}
            stretch="phone"
          />
        </div>
      ) : null}
    </div>
  )
}
