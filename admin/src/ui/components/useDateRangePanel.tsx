import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button } from './Button'
import { Calendar } from './Calendar'
import { validDay } from './calendarDays'
import type { DateRangePanelProps, DateRangePreset } from './DateRangePanel'
import { istToday } from './istDate'
import {
  ALL_DATES_VALUES,
  STANDARD_RANGES,
  dayCount,
  formatDayRange,
  isStandardRange,
  matchStandardRange,
  standardRangeDays,
  type StandardRange,
} from './rangePresets'
import styles from './DateRangePanel.module.css'

/* The period panel's staging and its two parts (see DateRangePanel.tsx for what the panel is). Kept out of
   that file so it exports components only (fast refresh). */

/** What is staged. `chip` is a standard range or the page's all-dates value; `from` is '' while no range
 *  is staged, and `to` is '' between the two calendar picks of a range. */
export interface DateRangeDraft {
  chip: string | null
  from: string
  to: string
}

type AppliedProps = Pick<
  DateRangePanelProps,
  'presets' | 'appliedPreset' | 'appliedFrom' | 'appliedTo' | 'customValue' | 'showAppliedRange'
>

/** The page's "no date filter" preset, if its presets list one. */
export function allDatesPreset(presets: readonly DateRangePreset[]): DateRangePreset | undefined {
  return presets.find((preset) => ALL_DATES_VALUES.includes(preset.value))
}

/** The period in force, as the panel stages it when it opens and as the field states it. */
export function appliedDraft(props: AppliedProps, today: string): DateRangeDraft {
  const { presets, appliedPreset, appliedFrom, appliedTo, customValue = 'custom', showAppliedRange = false } = props
  const from = validDay(appliedFrom)
  const to = validDay(appliedTo)
  const hasRange = Boolean(from && to && from <= to)

  if (allDatesPreset(presets)?.value === appliedPreset) return { chip: appliedPreset, from: '', to: '' }
  if ((showAppliedRange || appliedPreset === customValue) && from && to && hasRange) {
    return { chip: matchStandardRange(from, to, today) ?? null, from, to }
  }
  if (isStandardRange(appliedPreset)) return { chip: appliedPreset, ...standardRangeDays(appliedPreset, today) }
  return { chip: null, from: '', to: '' }
}

export interface DateRangePanelParts {
  /** The chips and the calendar. */
  picker: ReactNode
  /** The staged range, Reset and Apply. A sheet pins it under the scrolling picker. */
  footer: ReactNode
  /**
   * The phone sheet's Done: what Apply does when the staging is complete (a whole range, or the page's
   * all-dates choice) and differs from the period in force; otherwise it only closes (onDone). Nothing
   * staged and an unfinished range are not applied.
   */
  done: () => void
}

/**
 * The panel as two parts, for a host that lays them out itself (the phone sheet pins the footer). The
 * staging lives in the component that calls this, so mounting that component only while the popup is open
 * is what resets it on each opening.
 */
export function useDateRangePanel(
  props: DateRangePanelProps,
  options: { touch?: boolean } = {},
): DateRangePanelParts {
  const { presets, appliedPreset, appliedFrom, appliedTo, customValue = 'custom', showAppliedRange, onApply, onReset, onDone, min, max } = props
  const { touch = false } = options
  const today = validDay(props.today) ?? istToday()
  const blockedId = useId()
  const all = allDatesPreset(presets)

  const [draft, setDraft] = useState<DateRangeDraft>(() => appliedDraft(props, today))
  /* The calendar keeps its own month. A new key remounts it on the staged range's month; only a chip does
     that, so a pick on the calendar never turns the page under the pointer. */
  const [view, setView] = useState(0)

  /* The applied period can change under an open panel, so the staging follows it. The first run is the
     mount, which the initial state already covers. */
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      return
    }
    setDraft(appliedDraft({ presets, appliedPreset, appliedFrom, appliedTo, customValue, showAppliedRange }, today))
    setView((count) => count + 1)
    // presets is the page's constant list; the applied values are what can move
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedPreset, appliedFrom, appliedTo, customValue, showAppliedRange, today])

  const outOfBounds = (range: StandardRange) => {
    const days = standardRangeDays(range, today)
    return Boolean((validDay(min) && days.from < (min as string)) || (validDay(max) && days.to > (max as string)))
  }

  function stage(range: StandardRange) {
    setDraft({ chip: range, ...standardRangeDays(range, today) })
    setView((count) => count + 1)
  }

  function stageAllDates() {
    if (!all) return
    setDraft({ chip: all.value, from: '', to: '' })
    setView((count) => count + 1)
  }

  function pickDay(day: string) {
    setDraft((current) => {
      if (current.from === '' || current.to !== '') return { chip: null, from: day, to: '' }
      const from = day < current.from ? day : current.from
      const to = day < current.from ? current.from : day
      return { chip: matchStandardRange(from, to, today) ?? null, from, to }
    })
  }

  const allStaged = Boolean(all && draft.chip === all.value)
  const endDay = draft.to || draft.from
  const blocked = !allStaged && draft.from === ''

  function apply() {
    if (blocked) return
    if (allStaged && all) {
      onApply({ kind: 'preset', preset: all.value })
    } else {
      const range = draft.chip && isStandardRange(draft.chip) ? draft.chip : matchStandardRange(draft.from, endDay, today)
      if (range && presets.some((preset) => preset.value === range)) onApply({ kind: 'preset', preset: range })
      else onApply({ kind: 'custom', from: draft.from, to: endDay })
    }
    onDone?.()
  }

  function reset() {
    onReset?.()
    onDone?.()
  }

  function done() {
    const applied = appliedDraft({ presets, appliedPreset, appliedFrom, appliedTo, customValue, showAppliedRange }, today)
    const complete = allStaged || (draft.from !== '' && draft.to !== '')
    const changed = allStaged
      ? applied.chip !== draft.chip
      : draft.from !== applied.from || draft.to !== applied.to
    if (complete && changed) apply()
    else onDone?.()
  }

  const count = draft.from ? dayCount(draft.from, endDay) : 0
  const summaryRange = draft.from ? formatDayRange(draft.from, endDay) : allStaged && all ? all.label : 'No dates picked'
  const summaryNote = draft.from
    ? draft.to === ''
      ? 'Pick the end date'
      : `${count} ${count === 1 ? 'day' : 'days'}`
    : allStaged
      ? ''
      : 'Pick a range or a day'

  const picker = (
    <div className={clsx(styles.picker, touch && styles.touch)}>
      <div className={styles.chips} role="group" aria-label="Quick ranges">
        {all ? (
          <button
            type="button"
            className={clsx(styles.chip, styles.chipWide)}
            aria-pressed={allStaged}
            onClick={stageAllDates}
          >
            {all.label}
          </button>
        ) : null}
        {STANDARD_RANGES.map((range) => (
          <button
            key={range.value}
            type="button"
            className={styles.chip}
            aria-pressed={draft.chip === range.value}
            disabled={outOfBounds(range.value)}
            onClick={() => stage(range.value)}
          >
            {range.label}
          </button>
        ))}
      </div>
      <Calendar
        key={view}
        className={styles.calendar}
        start={draft.from}
        end={draft.to}
        defaultFocus={endDay || undefined}
        min={min}
        max={max}
        today={today}
        onSelect={pickDay}
        /* no foot: its "Today" link picks a day, a second Today under the chip that stages the range */
        showFoot={false}
      />
    </div>
  )

  const footer = (
    <div className={clsx(styles.foot, touch && styles.touch)}>
      <div className={styles.summary}>
        <span className={styles.summaryRange}>{summaryRange}</span>
        <span className={styles.summaryNote} id={blockedId} aria-live="polite">
          {summaryNote}
        </span>
      </div>
      <div className={styles.actions}>
        {onReset ? (
          <Button size={touch ? 'lg' : 'md'} className={styles.action} onClick={reset}>
            Reset
          </Button>
        ) : null}
        <Button
          variant="primary"
          size={touch ? 'lg' : 'md'}
          className={clsx(styles.action, styles.apply)}
          aria-disabled={blocked || undefined}
          aria-describedby={blocked ? blockedId : undefined}
          onClick={apply}
        >
          Apply
        </Button>
      </div>
    </div>
  )

  return { picker, footer, done }
}
