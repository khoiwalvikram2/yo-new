import { useEffect, useState, type ReactNode } from 'react'
import { IconCalendar } from '@tabler/icons-react'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { strokeFor } from '@/ui/components/icons'
import { useDashboardStore, type DateRangePreset } from '@/state/dashboardStore'
import { nowIST } from '@/shared/utils/date'
import { firstName, greeting } from './homeModel'
import styles from './DashboardHome.module.css'

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'last7days', label: '7 days' },
  { value: 'last30days', label: '30 days' },
] as const

/** The IST clock, to the minute, as the topbar keeps it. */
function useMinute() {
  const [now, setNow] = useState(() => nowIST())
  useEffect(() => {
    const id = window.setInterval(() => setNow(nowIST()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

/** The date line, the greeting and the period control over the dashboard; `tabs` is the quiet tab row. Pass
 *  `period={false}` where the toolbar's period button already sets the range (the other tabs), so there is one control. */
export function DashboardHead({ name, tabs, period = true }: { name?: string | null; tabs?: ReactNode; period?: boolean }) {
  const now = useMinute()
  const preset = useDashboardStore((s) => s.filters.dateRange.preset)
  const setPreset = useDashboardStore((s) => s.setDateRangePreset)
  const who = firstName(name)

  return (
    <header className={styles.head}>
      <div className={styles.greet}>
        <p className={styles.date}>
          <IconCalendar size={14} stroke={strokeFor(14)} aria-hidden="true" />
          {now.format('dddd, D MMMM · h:mm A')} IST
        </p>
        <h2 className={styles.title}>{who ? `${greeting(now.hour())}, ${who}` : greeting(now.hour())}</h2>
      </div>
      <div className={styles.controls}>
        {tabs ? <div className={styles.tabs}>{tabs}</div> : null}
        {period ? (
          <SegmentedControl<string>
            label="Period"
            value={preset}
            options={PERIODS}
            onChange={(value) => setPreset(value as DateRangePreset)}
            stretch="phone"
          />
        ) : null}
      </div>
    </header>
  )
}
