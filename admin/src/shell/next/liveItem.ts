export interface LiveItem {
  text: string
  count: number
  label: string
  to: string
}

/** The most urgent waiting thing: withdrawals first (money owed), then deposits; null when nothing waits. */
export function pickLiveItem(counts: { withdrawals: number; deposits: number }): LiveItem | null {
  if (counts.withdrawals > 0) {
    return { text: `${counts.withdrawals} ${counts.withdrawals === 1 ? 'withdrawal' : 'withdrawals'} waiting`, count: counts.withdrawals, label: `${counts.withdrawals === 1 ? 'withdrawal' : 'withdrawals'} waiting`, to: '/payments/withdrawals' }
  }
  if (counts.deposits > 0) {
    return { text: `${counts.deposits} ${counts.deposits === 1 ? 'deposit' : 'deposits'} waiting`, count: counts.deposits, label: `${counts.deposits === 1 ? 'deposit' : 'deposits'} waiting`, to: '/payments/deposits' }
  }
  return null
}
