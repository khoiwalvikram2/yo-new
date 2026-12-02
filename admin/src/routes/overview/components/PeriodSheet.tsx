import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply, DateRangePreset as PanelPreset } from '@/ui/components/DateRangePanel'
import { istDayEnd, istDayOf, istDayStart, istToday } from '@/ui/components/istDate'
import { useDashboardStore, type DateRangePreset } from '@/state/dashboardStore'

/* The dashboard's period control: the kit's period field wired to the dashboard store.
 *
 * The field is the one every date filter in the admin uses (owner's pick, 2026-11-18: option D of the
 * date-range mockups, built here first and then moved into the kit): one button stating the applied
 * range and naming its preset, which opens the quick ranges (Today, Yesterday, Last week, Last month), a
 * month calendar for any other range, and Apply — a bottom sheet below 640px, a popover from there up.
 * Everything inside is staged; the store changes on Apply only.
 *
 * The store holds instants; the field deals in IST calendar days. The two conversions live here: a day
 * starts at 18:30Z the evening before and ends at 18:29:59.999Z.
 *
 * The store resolves every preset to its dates, so the field is told the applied days are the range in
 * force (showAppliedRange). The four quick ranges are presets the store knows, so they are applied by
 * name and keep following the clock. 7D, 30D and This month are no longer offered, but a browser may have
 * one saved, so they are listed for the button to name. */

const PRESETS: readonly PanelPreset[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'lastWeek', label: 'Last week' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'last7days', label: '7D' },
  { value: 'last30days', label: '30D' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'custom', label: 'Custom' },
]

export interface PeriodSheetProps {
  /** Extra class on the field, for the page's own layout (the header gives it the row on a phone). */
  className?: string
}

export function PeriodSheet({ className }: PeriodSheetProps) {
  const { filters, setDateRange, setDateRangePreset } = useDashboardStore()
  const { preset, dateFrom, dateTo } = filters.dateRange

  function handleApply(payload: DateRangeApply) {
    if (payload.kind === 'preset') {
      setDateRangePreset(payload.preset as DateRangePreset)
      return
    }
    setDateRange({
      preset: 'custom',
      dateFrom: istDayStart(payload.from),
      dateTo: istDayEnd(payload.to),
    })
  }

  return (
    <DateRangeField
      className={className}
      label="Period"
      variant="secondary"
      size="md"
      presets={PRESETS}
      appliedPreset={preset}
      appliedFrom={istDayOf(dateFrom)}
      appliedTo={istDayOf(dateTo)}
      showAppliedRange
      /* the dashboard has nothing to show for a day that has not come */
      max={istToday()}
      onApply={handleApply}
    />
  )
}
