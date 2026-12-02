import clsx from 'clsx'
import { useDateRangePanel } from './useDateRangePanel'
import styles from './DateRangePanel.module.css'

/* The period panel every date filter in the admin opens (owner, 2026-11-18: option D of the date-range
 * mockups, first on the dashboard, then everywhere): quick-range chips, a month calendar for any other
 * range, a line stating what is staged, then Apply.
 *
 * The chips are the same on every page: Today, Yesterday, Last week, Last month, and before them the
 * page's own "no date filter" choice when its presets list one ('all' or 'allTime'). A page's other
 * presets (Last 7 days, This month…) are no longer offered here; the field still names one while it is
 * the period in force, and any range can be picked on the calendar.
 *
 * It stages: nothing reaches the page until Apply, and closing the panel throws the staging away, because
 * the host unmounts it. On the calendar the first pick starts a range and the second closes it, whichever
 * of the two days is earlier; one picked day applies as a one-day range.
 *
 * What Apply sends is the page's choice of words, not the panel's. A staged range the page lists as a
 * preset (it has a 'today', say) goes out as that preset, so the page keeps resolving it against the
 * clock. Any other range goes out as a custom range of days, which every page takes. So a page gets
 * "Last week" without its model having to learn what last week is.
 *
 * Days are `yyyy-MM-dd` strings throughout (`istDate.ts` turns them into instants). */

export interface DateRangePreset {
  value: string
  label: string
}

export type DateRangeApply =
  | { kind: 'preset'; preset: string }
  | { kind: 'custom'; from: string; to: string }

export interface DateRangePanelProps {
  /** The periods the page knows by name. They decide what Apply sends and how the field names the
   *  period in force; the chips themselves are the same everywhere. */
  presets: readonly DateRangePreset[]
  /** The preset in force, or `customValue` while a custom range is applied. */
  appliedPreset: string
  /** The applied custom range, as IST days. Read only while `appliedPreset` is the custom value, unless
   *  `showAppliedRange` says they hold for every preset. */
  appliedFrom?: string
  appliedTo?: string
  /** The preset value that means "a custom range". @default 'custom' */
  customValue?: string
  /** `appliedFrom` / `appliedTo` are the range in force whatever the preset (the dashboard store resolves
   *  every preset to its dates). Off, they are trusted only for a custom range: several pages pass the days
   *  a custom range would start from there, not the applied ones. @default false */
  showAppliedRange?: boolean
  onApply: (payload: DateRangeApply) => void
  /** Puts the page back on its default period. Without it the panel has no Reset button. */
  onReset?: () => void
  /** Called after an Apply that applied something, and after Reset, so a host popover can close. */
  onDone?: () => void
  /** Bounds for the calendar, as IST days. A chip whose range leaves them cannot be pressed. */
  min?: string
  max?: string
  /** Today as `yyyy-MM-dd`. @default istToday() */
  today?: string
  className?: string
}

/** The whole panel in one piece, as a popover shows it. */
export function DateRangePanel(props: DateRangePanelProps) {
  const { picker, footer } = useDateRangePanel(props)
  return (
    <div className={clsx(styles.panel, props.className)}>
      {picker}
      {/* square: the shared radius policy would otherwise round the ends of the divider above the footer */}
      <div className={styles.panelFoot} data-ui-radius="square">
        {footer}
      </div>
    </div>
  )
}
