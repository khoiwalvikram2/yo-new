import { fireEvent, screen, within } from '@testing-library/react'

/* Test helpers that drive the kit calendar the way a person does: turn the month, then press the day.
 * The period panel has no typed date inputs, so a test that needs a range far from today pages to it. */

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** The month the calendar inside `root` shows, as `yyyy-MM`. */
export function shownCalendarMonth(root: HTMLElement): string {
  const grid = root.querySelector('[data-day]')?.closest('[role="group"]')
  const [month, year] = (grid?.getAttribute('aria-label') ?? '').split(' ')
  const index = MONTHS.indexOf(month)
  if (!grid || index < 0) throw new Error('shownCalendarMonth: no calendar found')
  return `${year}-${String(index + 1).padStart(2, '0')}`
}

/** Pages the calendar inside `root` to the month of `day` (`yyyy-MM-dd`). */
export function turnCalendarTo(root: HTMLElement, day: string): void {
  const target = day.slice(0, 7)
  for (let turns = 0; turns < 240; turns += 1) {
    const shown = shownCalendarMonth(root)
    if (shown === target) return
    fireEvent.click(within(root).getByRole('button', { name: shown < target ? 'Next month' : 'Previous month' }))
    if (shownCalendarMonth(root) === shown) break
  }
  throw new Error(`turnCalendarTo: could not reach ${target} (a bound on the calendar?)`)
}

/** Presses one day on the calendar inside `root`, paging to its month first. */
export function pickCalendarDay(root: HTMLElement, day: string): void {
  turnCalendarTo(root, day)
  const button = root.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)
  if (!button) throw new Error(`pickCalendarDay: ${day} is not on the calendar`)
  fireEvent.click(button)
}

/** Picks a range the way the period panel takes one: the start day, then the end day. */
export function pickCalendarRange(root: HTMLElement, from: string, to: string): void {
  pickCalendarDay(root, from)
  pickCalendarDay(root, to)
}

/**
 * Opens the period field labelled `fieldLabel` (its button's name starts with that label), presses one chip
 * in its quick ranges and then Apply: the three presses that replaced a one-press preset button.
 */
export function applyQuickRange(fieldLabel: string, chip: string): void {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${fieldLabel}:`) }))
  const panel = screen.getByRole('dialog', { name: fieldLabel })
  fireEvent.click(within(within(panel).getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name: chip }))
  fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
}
