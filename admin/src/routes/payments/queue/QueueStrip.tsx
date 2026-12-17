import { useEffect } from 'react'
import { useQuery, type DocumentNode } from '@apollo/client'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Button } from '@/ui/components/Button'
import { Notice } from '@/ui/components/Notice'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON, type DashIconKey } from '@/ui/duotone/meanings'
import { Watermark } from '@/ui/duotone/Watermark'
import { formatWaiting, waitingMinutes } from '../queueModel'
import styles from './queue.module.css'

/** The figures the strip reads from adminWithdrawalRequestStats / adminDepositRequestStats. */
export interface QueueStats {
  pending: number
  /** Sum of the pending amounts, in the unit of totalAmount (the whitelabel currency). */
  pendingAmount: number
  /** Reviewed today (the whitelabel's day): done = paid or approved, failed = failed or rejected. */
  today: { done: number; doneAmount: number; failed: number }
}

/** The oldest pending request: the last row of the Pending list (the list is newest first). */
export interface OldestRequest {
  createdAt: string
  name: string
  amount: number
  currency: string
}

const COPY = {
  wd: { owed: 'to pay', done: 'Paid today', doneIcon: 'paid', failed: 'Failed today', failedSub: 'Payouts that did not go through' },
  dep: { owed: 'to credit', done: 'Approved today', doneIcon: 'verified', failed: 'Rejected today', failedSub: 'Payments not found' },
} as const

function Cell({ icon, label, value, sub }: { icon: DashIconKey; label: string; value: string; sub: string }) {
  return (
    <div className={styles.st}>
      <Watermark name={DASH_ICON[icon]} />
      <div className={styles.sl}><DuoIcon name={DASH_ICON[icon]} size={16} />{label}</div>
      <div className={styles.sv}>{value}</div>
      <div className={styles.ss}>{sub}</div>
    </div>
  )
}

/** The queue's strip (pay.js strip()): Waiting, Oldest, done today and failed today. A figure the API does not
 *  answer shows a dash, never a guess. Polls with the list; `revision` refetches after an action. */
export function QueueStrip({ kind, query, field, oldest, now, revision }: {
  kind: 'wd' | 'dep'
  query: DocumentNode
  field: 'adminWithdrawalRequestStats' | 'adminDepositRequestStats'
  oldest: OldestRequest | null
  now: number
  revision: number
}) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()
  const { data, error, refetch } = useQuery<Record<string, Partial<QueueStats> | undefined>>(query, {
    errorPolicy: 'all', fetchPolicy: 'cache-and-network', pollInterval: 15000,
  })
  useEffect(() => { if (revision > 0) void refetch().catch(() => {}) }, [revision, refetch])
  const stats = data?.[field]
  if (error && !stats) {
    return (
      <Notice tone="error" title="Statistics unavailable" action={<Button onClick={() => void refetch()}>Retry stats</Button>}>
        {error.message}
      </Notice>
    )
  }
  const copy = COPY[kind]
  const money = (value: number | undefined) => (value === undefined ? '—' : formatAmount(convertFromWhitelabelCurrency(value)))
  const count = (value: number | undefined) => (value === undefined ? '—' : value.toLocaleString('en-US'))
  const pending = stats?.pending
  const today = stats?.today

  return (
    <section className={styles.strip} aria-label={kind === 'wd' ? 'Withdrawals today' : 'Deposits today'}>
      <Cell icon="hourglass" label="Waiting" value={count(pending)}
        sub={pending === undefined ? '' : pending ? `${money(stats?.pendingAmount)} ${copy.owed}` : 'All clear'} />
      <Cell icon="clock" label="Oldest" value={oldest && pending ? formatWaiting(waitingMinutes(oldest.createdAt, now)) : '—'}
        sub={oldest && pending ? `${oldest.name} · ${formatAmount(oldest.amount, oldest.currency)}` : 'Nothing waiting'} />
      <Cell icon={copy.doneIcon} label={copy.done} value={count(today?.done)} sub={money(today?.doneAmount)} />
      <Cell icon="close" label={copy.failed} value={count(today?.failed)} sub={copy.failedSub} />
    </section>
  )
}
