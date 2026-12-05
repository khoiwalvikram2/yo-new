import { ROUTES } from '@/shared/core/constants'

export interface LiveItem {
  text: string
  count: number
  label: string
  /** the short noun the phone pill keeps beside the count */
  short: string
  to: string
}

function item(count: number, one: string, many: string, short: string, to: string): LiveItem {
  const noun = count === 1 ? one : many
  return { text: `${count} ${noun} waiting`, count, label: `${noun} waiting`, short, to }
}

/** The most urgent waiting thing: withdrawals first (money owed), then deposits; null when nothing waits. */
export function pickLiveItem(counts: { withdrawals: number; deposits: number }): LiveItem | null {
  if (counts.withdrawals > 0) return item(counts.withdrawals, 'withdrawal', 'withdrawals', counts.withdrawals === 1 ? 'payout' : 'payouts', ROUTES.PAYMENTS_WITHDRAWALS)
  if (counts.deposits > 0) return item(counts.deposits, 'deposit', 'deposits', counts.deposits === 1 ? 'deposit' : 'deposits', ROUTES.PAYMENTS_DEPOSITS)
  return null
}
