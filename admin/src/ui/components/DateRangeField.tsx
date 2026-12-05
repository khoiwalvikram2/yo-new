import { useState } from 'react'
import { IconCalendar } from '@tabler/icons-react'
import clsx from 'clsx'
import { Button, type ButtonSize } from './Button'
import { DateRangePanel, type DateRangePanelProps } from './DateRangePanel'
import { Popover } from './Popover'
import { Sheet } from './Sheet'
import { validDay } from './calendarDays'
import { strokeFor } from './icons'
import { istToday } from './istDate'
import { STANDARD_RANGES, formatDayRange } from './rangePresets'
import { appliedDraft, useDateRangePanel } from './useDateRangePanel'
import { usePhonePresentation } from './usePhonePresentation'
import styles from './DateRangeField.module.css'

export interface DateRangeFieldProps
  extends Omit<DateRangePanelProps, 'className' | 'onDone'> {
  /** Names the trigger and its popover. @default 'Period' */
  label?: string
  /** Visible text for the controlled value, in place of the range and its tag. */
  valueLabel?: string
  /** @default 'sm' */
  size?: Extract<ButtonSize, 'sm' | 'md'>
  /** The button's face: the filter rows' pill, or a plain button beside a page title. @default 'pill' */
  variant?: 'pill' | 'secondary'
  disabled?: boolean
  className?: string
  panelClassName?: string
}

/** What the button says: the range in force and the name it goes by, or a name alone when there is no
 *  range to state (all dates, or a preset whose days the page did not give). */
function triggerText(props: DateRangeFieldProps, today: string): { text: string; tag?: string } {
  const { presets, appliedPreset, customValue = 'custom', valueLabel } = props
  if (valueLabel !== undefined) return { text: valueLabel }
  const named = presets.find((preset) => preset.value === appliedPreset)?.label
  const applied = appliedDraft(props, today)
  if (!applied.from) return { text: named ?? appliedPreset }
  const text = formatDayRange(applied.from, applied.to)
  if (appliedPreset !== customValue) return { text, tag: named ?? appliedPreset }
  return { text, tag: STANDARD_RANGES.find((range) => range.value === applied.chip)?.label ?? 'Custom' }
}

interface SheetProps {
  panel: DateRangePanelProps
  onClose: () => void
}

/* The phone sheet: the kit's Sheet, with the staged range, Reset and Apply pinned in its foot under the
   scrolling picker. Its own component, mounted only while open, so the staging starts from the applied
   period on every opening, as the popover's does. Done in its head keeps a complete staged range (as
   Apply would) and then closes; Escape and the scrim close it and throw the staging away. */
function RangeSheet({ panel, onClose }: SheetProps) {
  const { picker, footer, done } = useDateRangePanel(panel, { touch: true })
  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      onDone={done}
      title="Select dates"
      footer={footer}
    >
      {picker}
    </Sheet>
  )
}

/**
 * Controlled period field: one button stating the period in force, which opens the period panel (quick
 * ranges, a calendar, Apply) as a popover, or as a bottom sheet below 640px. The panel owns only a
 * temporary draft; the applied preset/range always comes back through props, so closing without Apply
 * discards the draft (the sheet's Done excepted: it applies a complete one).
 */
export function DateRangeField(props: DateRangeFieldProps) {
  const { label = 'Period', size = 'sm', variant = 'pill', disabled = false, className, panelClassName } = props
  const [open, setOpen] = useState(false)
  const phone = usePhonePresentation()
  const today = validDay(props.today) ?? istToday()
  const { text, tag } = triggerText(props, today)

  const panel: DateRangePanelProps = {
    presets: props.presets,
    appliedPreset: props.appliedPreset,
    appliedFrom: props.appliedFrom,
    appliedTo: props.appliedTo,
    customValue: props.customValue,
    showAppliedRange: props.showAppliedRange,
    onApply: props.onApply,
    onReset: props.onReset,
    onDone: () => setOpen(false),
    min: props.min,
    max: props.max,
    today,
  }

  const face = {
    variant,
    size,
    disabled,
    className: styles.trigger,
    icon: <IconCalendar size={16} stroke={strokeFor(16)} />,
    'aria-label': tag ? `${label}: ${text}, ${tag}` : `${label}: ${text}`,
  }
  const faceLabel = (
    <span className={styles.triggerInner}>
      <span className={styles.range}>{text}</span>
      {tag ? <span className={styles.tag}>{tag}</span> : null}
    </span>
  )

  if (phone) {
    return (
      <span className={clsx(styles.field, className)} data-caption={label}>
        <Button
          {...face}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={(event) => {
            // Safari does not focus a pressed button, and the sheet gives focus back to what held it as it opened.
            event.currentTarget.focus()
            setOpen(true)
          }}
        >
          {faceLabel}
        </Button>
        {open ? <RangeSheet panel={panel} onClose={() => setOpen(false)} /> : null}
      </span>
    )
  }

  return (
    <span className={clsx(styles.field, className)} data-caption={label}>
      <Popover
        open={open}
        onOpenChange={setOpen}
        placement="bottom-end"
        label={label}
        trigger={<Button {...face}>{faceLabel}</Button>}
      >
        <DateRangePanel {...panel} className={clsx(styles.panel, panelClassName)} />
      </Popover>
    </span>
  )
}

/* In a FilterBar the period field stays in the bar when the other controls fold into the Filters sheet
   (FilterBar.tsx, isPinned): the date filter is in sight on every page. */
DateRangeField.filterBarPinned = true
