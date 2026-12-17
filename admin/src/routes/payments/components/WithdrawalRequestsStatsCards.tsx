import { useEffect } from 'react'
import { useQuery } from '@apollo/client'
import { ADMIN_WITHDRAWAL_REQUEST_STATS } from '@/lib/graphql/withdrawals'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Button } from '@/ui/components/Button'
import { Notice } from '@/ui/components/Notice'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { calculateWithdrawalStats, type WithdrawalStats } from '../withdrawalRequestsModel'

/** The queue's one stat strip: today's four figures (all requests of the whitelabel, whatever the table shows). */
export function WithdrawalRequestsStatsCards({ revision = 0 }: { revision?: number }) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()

  // Full-tenant aggregates are independent of the paginated table filters.
  const { data, loading, error, refetch } = useQuery<{ adminWithdrawalRequestStats: WithdrawalStats }>(ADMIN_WITHDRAWAL_REQUEST_STATS, {
    errorPolicy: 'all', fetchPolicy: 'cache-and-network', pollInterval: 15000,
  })
  useEffect(() => { if (revision > 0) void refetch().catch(() => {}) }, [revision, refetch])
  const stats = data?.adminWithdrawalRequestStats ?? calculateWithdrawalStats([])
  if (error && !data?.adminWithdrawalRequestStats) return <Notice tone="error" title="Statistics unavailable" action={<Button onClick={() => void refetch()}>Retry stats</Button>}>{error.message}</Notice>
  // Until the first answer the figures hold their height with placeholders; a refetch keeps the last figures.
  const pending = loading && !data

  return (
    <StatStrip label="Withdrawal request statistics">
      <Stat variant="bare" label="Pending" value={stats.pending} note={`${stats.processing} processing`} loading={pending} />
      <Stat variant="bare" label="Completed" value={stats.completed} note={formatAmount(convertFromWhitelabelCurrency(stats.totalAmount))} loading={pending} />
      <Stat variant="bare" label="Failed" value={stats.failed} note={stats.totalRequests > 0 ? `${stats.failureRate}% of total` : '—'} loading={pending} />
      <Stat variant="bare" label="Completion rate" value={`${stats.completionRate}%`} note={`${stats.completed} of ${stats.totalRequests}`} loading={pending} />
    </StatStrip>
  )
}
