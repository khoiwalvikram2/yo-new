import { useState } from 'react'
import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply } from '@/ui/components/DateRangePanel'
import {
  REPORTING_DATE_PRESET_OPTIONS,
  isReportingDatePreset,
  reportingPresetPeriod,
  type ReportingDateFilterProps,
  type ReportingDatePreset,
  type ReportingPeriod,
} from '../reportingDateFilter'

export interface ReportingPeriodFilterProps extends ReportingDateFilterProps {
  /** `sm` for a filter row or card head, `md` beside a page title. @default 'sm' */
  size?: 'sm' | 'md'
  className?: string
}

/**
 * The reports' period control, with the props the reports have always given it: `dateFrom`, `dateTo`
 * (IST `yyyy-MM-dd` days), `preset`, and `onChange(dateFrom, dateTo, preset)`.
 *
 * It is the kit's period field, the one every date filter in the admin uses (owner, 2026-11-18): one
 * button stating the applied period, which opens All time, Today, Yesterday, Last week and Last month as
 * chips, a calendar for any other range, and Apply. It replaced a range pill beside a rail of one-press
 * presets, and a separate layout for the FilterBar's folded Filters sheet; the field lays itself out for
 * that sheet.
 *
 * All time, Today and Yesterday are presets the reports know, so they are applied by name and resolved
 * here against the IST clock. Last week, Last month and anything picked on the calendar arrive as a custom
 * range of days. `preset` is controlled when given; without it the control keeps its own, starting on
 * All time.
 */
export function ReportingPeriodFilter({
  dateFrom,
  dateTo,
  preset,
  onChange,
  size = 'sm',
  className,
}: ReportingPeriodFilterProps) {
  const [ownPreset, setOwnPreset] = useState<ReportingDatePreset>(preset ?? 'allTime')
  const applied = preset ?? ownPreset

  const choose = (next: ReportingPeriod) => {
    setOwnPreset(next.preset)
    onChange(next.dateFrom, next.dateTo, next.preset)
  }

  const applyFromPanel = (payload: DateRangeApply) => {
    if (payload.kind === 'custom') {
      choose({ dateFrom: payload.from, dateTo: payload.to, preset: 'custom' })
      return
    }
    if (isReportingDatePreset(payload.preset)) choose(reportingPresetPeriod(payload.preset))
  }

  return (
    <DateRangeField
      className={className}
      label="Period"
      size={size}
      presets={REPORTING_DATE_PRESET_OPTIONS}
      appliedPreset={applied}
      appliedFrom={dateFrom}
      appliedTo={dateTo}
      customValue="custom"
      onApply={applyFromPanel}
      onReset={() => choose(reportingPresetPeriod('allTime'))}
    />
  )
}

/* It is the period field under another name, so it stays in a narrow FilterBar the same way
   (FilterBar.tsx, isPinned). */
ReportingPeriodFilter.filterBarPinned = true
