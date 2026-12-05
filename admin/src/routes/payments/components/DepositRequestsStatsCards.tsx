import { useEffect } from 'react'
import { useQuery } from '@apollo/client'
import { ADMIN_DEPOSIT_REQUEST_STATS } from '@/lib/graphql/deposits'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Button } from '@/ui/components/Button'
import { Notice } from '@/ui/components/Notice'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { calculateDepositStats, type DepositStats } from '../depositRequestsModel'

/** The queue's one stat strip: today's four figures (all requests of the whitelabel, whatever the table shows). */
export function DepositRequestsStatsCards({ revision = 0 }: { revision?: number }) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()

  const { data, loading, error, refetch } = useQuery<{ adminDepositRequestStats: DepositStats }>(ADMIN_DEPOSIT_REQUEST_STATS, {
    errorPolicy: 'all', fetchPolicy: 'cache-and-network', pollInterval: 15000,
  })
  useEffect(() => { if (revision > 0) void refetch().catch(() => {}) }, [revision, refetch])
  const stats = data?.adminDepositRequestStats ?? calculateDepositStats([])
  if (error && !data?.adminDepositRequestStats) return <Notice tone="error" title="Statistics unavailable" action={<Button onClick={() => void refetch()}>Retry stats</Button>}>{error.message}</Notice>
  // Until the first answer the figures hold their height with placeholders; a refetch keeps the last figures.
  const pending = loading && !data

  return (
    <StatStrip label="Deposit request statistics">
      <Stat variant="bare" label="Pending" value={stats.pending} note={`${stats.totalRequests} total requests`} loading={pending} />
      <Stat variant="bare" label="Approved" value={stats.approved} note={formatAmount(convertFromWhitelabelCurrency(stats.totalAmount))} loading={pending} />
      <Stat variant="bare" label="Rejected" value={stats.rejected} note={stats.totalRequests > 0 ? `${stats.rejectionRate}% of total` : '—'} loading={pending} />
      <Stat variant="bare" label="Approval rate" value={`${stats.approvalRate}%`} note={`${stats.approved} of ${stats.totalRequests}`} loading={pending} />
    </StatStrip>
  )
}
