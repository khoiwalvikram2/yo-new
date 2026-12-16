/**
 * dashboardPace's slots and windows, pure (dashboard rethink, 2026-12-16). A slot is an hour or a calendar day in the
 * whitelabel's time zone (IST in "All whitelabels" mode), named by the ISO instant it starts at.
 *
 *   start = floor(dateFrom), end = ceil(dateTo), span = end - start (HOUR at most 48 h, DAY at most 92 days).
 *   Current window [start, end): its points run from start to the slot holding cut = min(now, dateTo).
 *   Previous window [start - span, start): every slot.
 *   "By now": the previous window from its start up to the same elapsed time, [start - span, sameTimeEnd].
 */
import { GraphQLError } from 'graphql'
import { DateTime } from 'luxon'

export type PaceBucket = 'HOUR' | 'DAY'

const UNIT = { HOUR: 'hour', DAY: 'day' } as const
const STEP = { HOUR: { hours: 1 }, DAY: { days: 1 } } as const
const MAX_SPAN_MS = { HOUR: 48 * 3_600_000, DAY: 92 * 86_400_000 } as const

const badInput = (message: string) => new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } })

const floor = (at: Date, bucket: PaceBucket, tz: string) => DateTime.fromJSDate(at, { zone: tz }).startOf(UNIT[bucket])

/** The ISO start of the slot holding `at`. */
export function slotStart(at: string | Date, bucket: PaceBucket, tz: string): string {
  return floor(new Date(at), bucket, tz).toUTC().toISO()!
}

/** Every slot start in [from, to), ISO. */
function slots(from: Date, to: Date, bucket: PaceBucket, tz: string): string[] {
  const out: string[] = []
  for (let at = floor(from, bucket, tz); at.toMillis() < to.getTime(); at = at.plus(STEP[bucket])) out.push(at.toUTC().toISO()!)
  return out
}

export interface PaceWindows {
  start: Date
  /** Exclusive. */
  end: Date
  /** min(now, dateTo): where the current window's figures stop. */
  cut: Date
  previousStart: Date
  /** Inclusive end of the previous window's "by now" part. */
  sameTimeEnd: Date
  currentSlots: string[]
  previousSlots: string[]
}

export function paceWindows(
  range: { dateFrom?: string; dateTo?: string },
  bucket: PaceBucket,
  tz: string,
  now: Date,
): PaceWindows {
  const from = new Date(range.dateFrom ?? NaN)
  const to = new Date(range.dateTo ?? NaN)
  if (isNaN(from.getTime())) throw badInput('dashboardPace: dateFrom must be an ISO date')
  if (isNaN(to.getTime())) throw badInput('dashboardPace: dateTo must be an ISO date')
  if (from > to) throw badInput('dashboardPace: dateFrom must be before dateTo')
  const start = floor(from, bucket, tz)
  const toSlot = floor(to, bucket, tz)
  const end = (toSlot.toMillis() === to.getTime() ? toSlot : toSlot.plus(STEP[bucket])).toJSDate()
  const span = end.getTime() - start.toMillis()
  if (span > MAX_SPAN_MS[bucket]) {
    throw badInput(`dashboardPace: a ${bucket === 'HOUR' ? 'by-hour window is at most 48 hours' : 'by-day window is at most 92 days'}`)
  }
  const startDate = start.toJSDate()
  const cut = new Date(Math.min(now.getTime(), to.getTime()))
  const previousStart = new Date(startDate.getTime() - span)
  return {
    start: startDate,
    end,
    cut,
    previousStart,
    sameTimeEnd: new Date(previousStart.getTime() + Math.max(0, cut.getTime() - startDate.getTime())),
    currentSlots: cut < startDate ? [] : slots(startDate, new Date(cut.getTime() + 1), bucket, tz),
    previousSlots: slots(previousStart, startDate, bucket, tz),
  }
}
