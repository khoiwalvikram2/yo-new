import type { ReactNode } from 'react'
import { IconCalendar } from '@tabler/icons-react'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { strokeFor } from '@/ui/components/icons'
import { useDashboardStore, type DateRangePreset } from '@/state/dashboardStore'
import { firstName, greeting, periodName, rangeText } from './homeModel'
import { useIstNow } from './useIstNow'
import styles from './DashboardHome.module.css'

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'last7days', label: '7 days' },
  { value: 'last30days', label: '30 days' },
] as const
const OFFERED: readonly string[] = PERIODS.map((p) => p.value)

/** The date line, the greeting and the period control over the dashboard; `tabs` is the quiet tab row. Pass
 *  `period={false}` where the toolbar's period button already sets the range (the other tabs), so there is one control.
 *  `scope` (the whitelabel, or "All whitelabels") joins the date line on phones, where the toolbar hides its second line.
 *  `greeting={false}` leaves only the tab row (the Overview, whose zones carry the time and the period). */
export function DashboardHead({ name, tabs, period = true, scope, greeting: greet = true }: { name?: string | null; tabs?: ReactNode; period?: boolean; scope?: string; greeting?: boolean }) {
  const now = useIstNow()
  const range = useDashboardStore((s) => s.filters.dateRange)
  const setPreset = useDashboardStore((s) => s.setDateRangePreset)
  const who = firstName(name)
  // A period picked elsewhere (the Financial tab's period button, a custom range) has no button here: name it.
  const applied = OFFERED.includes(range.preset) ? null : range.preset === 'custom' ? rangeText(range) : `${periodName(range.preset, range)} · ${rangeText(range)}`

  return (
    <header className={styles.head}>
      {greet ? <div className={styles.greet}>
        <p className={styles.date}>
          <IconCalendar size={14} stroke={strokeFor(14)} aria-hidden="true" />
          {now.format('dddd, D MMMM · h:mm A')} IST
          {scope ? <span className={styles.scope}> · {scope}</span> : null}
        </p>
        <h2 className={styles.title}>{who ? `${greeting(now.hour())}, ${who}` : greeting(now.hour())}</h2>
      </div> : null}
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
    </header>
  )
}
