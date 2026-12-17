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
  return pending === undefined ? 'Payments' : `Payments · ${pending.toLocaleString('en-US')} pending`
}

/** The pagination's summary without the filler: "1–10 of 25". */
export function rangeSummary({ range, total }: { range: string; total: number }): string {
  return `${range} of ${total.toLocaleString('en-US')}`
}
