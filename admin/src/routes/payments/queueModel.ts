/* What the Withdrawals and Deposits queues share: the status tabs, how long a request has waited, how an amount
   and an account read in one line, and the toolbar's count line. */

/** The tab for "every status": the list query takes an empty status for it, and a tab needs a value of its own. */
export const ALL_STATUSES_TAB = 'ALL'

export interface QueueStatusTab {
  value: string
  label: string
}

export function statusTab(status: string): string {
  return status || ALL_STATUSES_TAB
}

export function statusFromTab(tab: string): string {
  return tab === ALL_STATUSES_TAB ? '' : tab
}

/** A request is due within the hour (the mockup's target): its waiting time warms toward it. */
export const WAITING_TARGET_MINUTES = 60

/** Whole minutes since the request was made; NaN for a date that does not parse. */
export function waitingMinutes(createdAt: string, now: number): number {
  const made = Date.parse(createdAt)
  if (!Number.isFinite(made)) return Number.NaN
  return Math.max(0, Math.floor((now - made) / 60_000))
}

/** "52 min", "3 h 5 min", "2 d 2 h". */
export function formatWaiting(minutes: number): string {
  if (!Number.isFinite(minutes)) return '—'
  if (minutes < 1) return 'Under 1 min'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    const rest = minutes % 60
    return rest ? `${hours} h ${rest} min` : `${hours} h`
  }
  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  return restHours ? `${days} d ${restHours} h` : `${days} d`
}

/** Paise are shown only when the amount has them, so a payout is never rounded on screen. */
export function amountDecimals(amount: number): 0 | 2 {
  return Math.round(Math.abs(amount) * 100) % 100 === 0 ? 0 : 2
}

/** Rupees group in lakhs and crores; other currencies in thousands. */
export function moneyUnits(currency: string | null | undefined): 'indian' | 'western' {
  return !currency || currency === 'INR' ? 'indian' : 'western'
}

/** The last four characters of an account number, which is what an operator compares. */
export function accountTail(value: string | null | undefined): string {
  return (value ?? '').trim().slice(-4)
}

/** The toolbar's second line; the count once the statistics have answered. */
export function pendingLine(pending: number | undefined): string {
  if (pending === undefined) return 'Payments'
  return pending ? `Payments · ${pending.toLocaleString('en-US')} waiting` : 'Payments · all clear'
}

/** One meaning per colour: under an hour plain, over an hour amber, over a day red. */
export type WaitLevel = 'ok' | 'late' | 'old'

export function waitLevel(minutes: number): WaitLevel {
  if (!(minutes >= WAITING_TARGET_MINUTES)) return 'ok'
  return minutes < 24 * 60 ? 'late' : 'old'
}

/** The request to open once `actedId` is handled: the next open one after it in list order, else the first
 *  open one before it; null when none is left (the queue reads "All clear"). */
export function nextOpenAfter<T extends { id: string }>(rows: readonly T[], actedId: string, isOpen: (row: T) => boolean): T | null {
  const at = rows.findIndex((row) => row.id === actedId)
  const order = at < 0 ? rows : [...rows.slice(at + 1), ...rows.slice(0, at)]
  return order.find((row) => row.id !== actedId && isOpen(row)) ?? null
}

/** The queue list's page sizes (owner 2026-12-17: 20 by default). */
export const QUEUE_PAGE_SIZES = [20, 50, 100] as const
export const QUEUE_PAGE_SIZE = 20

export interface QueuePage {
  /** "21–40 of 86", or "8 of 8" on one page. */
  range: string
  pages: number
  hasPrev: boolean
  hasNext: boolean
  /** The rows the "Next n" button at the list's end brings. */
  nextCount: number
}

export function queuePage(total: number, page: number, pageSize: number): QueuePage {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, total)
  const count = total.toLocaleString('en-US')
  return {
    range: pages > 1 ? `${start.toLocaleString('en-US')}–${end.toLocaleString('en-US')} of ${count}` : `${count} of ${count}`,
    pages,
    hasPrev: page > 1,
    hasNext: page < pages,
    nextCount: Math.max(0, Math.min(pageSize, total - page * pageSize)),
  }
}

/** The pagination's summary without the filler: "1–10 of 25". */
export function rangeSummary({ range, total }: { range: string; total: number }): string {
  return `${range} of ${total.toLocaleString('en-US')}`
}

/** "Asked 5 Dec, 19:34 · waiting 2 h", or "Asked … · completed 17 Dec, 15:40 by Priya". */
export function headMeta({ asked, waiting, statusLabel, reviewed, reviewerName }: {
  asked: string
  waiting: string | null
  statusLabel: string
  reviewed: string | null
  reviewerName?: string | null
}): string {
  if (waiting !== null) return `Asked ${asked} · waiting ${waiting}`
  if (!reviewed) return `Asked ${asked}`
  return `Asked ${asked} · ${statusLabel.toLowerCase()} ${reviewed}${reviewerName ? ` by ${reviewerName}` : ''}`
}
