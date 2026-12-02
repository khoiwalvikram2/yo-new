import { MONTHS, addDays, firstOfMonth, weekday } from './calendarDays'
import { isDayString } from './istDate'

/* The ranges every date filter in the admin offers (owner, 2026-11-18): Today, Yesterday, Last week and
 * Last month. Kept apart from the components so a page model and a test can ask for the same days the
 * chips stage. Everything here is calendar arithmetic on `yyyy-MM-dd` days; the caller says what today is. */

export type StandardRange = 'today' | 'yesterday' | 'lastWeek' | 'lastMonth'

export const STANDARD_RANGES: ReadonlyArray<{ value: StandardRange; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'lastWeek', label: 'Last week' },
  { value: 'lastMonth', label: 'Last month' },
]

export function isStandardRange(value: string): value is StandardRange {
  return STANDARD_RANGES.some((range) => range.value === value)
}

/** The preset values the pages use for "no date filter". A page that lists one gets it as a chip. */
export const ALL_DATES_VALUES: readonly string[] = ['all', 'allTime']

export interface DayRange {
  from: string
  to: string
}

/**
 * The days a standard range covers, counted from `today`.
 * Last week is the Monday-to-Sunday week before the one today is in, the same week the weekly losing bonus
 * and the commission cycles count; last month is the calendar month before this one.
 */
export function standardRangeDays(range: StandardRange, today: string): DayRange {
  switch (range) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday': {
      const day = addDays(today, -1)
      return { from: day, to: day }
    }
    case 'lastWeek': {
      const thisMonday = addDays(today, -weekday(today))
      return { from: addDays(thisMonday, -7), to: addDays(thisMonday, -1) }
    }
    case 'lastMonth': {
      const to = addDays(firstOfMonth(today), -1)
      return { from: firstOfMonth(to), to }
    }
  }
}

/** The standard range whose days are exactly these, if there is one. */
export function matchStandardRange(from: string, to: string, today: string): StandardRange | undefined {
  return STANDARD_RANGES.find((range) => {
    const days = standardRangeDays(range.value, today)
    return days.from === from && days.to === to
  })?.value
}

/** How many days a range covers, both ends included. */
export function dayCount(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}

/** "09 Nov 2026": a day the way the app prints dates. Anything that is not a day comes back as given. */
export function formatDay(day: string): string {
  if (!isDayString(day)) return day
  const [year, month, date] = day.split('-')
  return `${date} ${MONTHS[Number(month) - 1].slice(0, 3)} ${year}`
}

/** "09 Nov 2026 – 15 Nov 2026". */
export function formatDayRange(from: string, to: string): string {
  return `${formatDay(from)} – ${formatDay(to)}`
}
