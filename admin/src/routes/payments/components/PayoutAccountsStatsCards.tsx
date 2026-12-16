import { Notice } from '@/ui/components/Notice'
import { Button } from '@/ui/components/Button'
import { useEffect } from 'react'
import { useQuery } from '@apollo/client'
import { ADMIN_PAYOUT_ACCOUNT_STATS } from '@/lib/graphql/payoutAccounts'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { calculatePayoutAccountStats, type PayoutAccountStats } from '../payoutAccountApprovalsModel'

export function PayoutAccountsStatsCards({ revision = 0 }: { revision?: number }) {
  // Full-tenant aggregates are independent of the paginated table filters.
  const { data, loading, error, refetch } = useQuery<{ adminPayoutAccountStats: PayoutAccountStats }>(ADMIN_PAYOUT_ACCOUNT_STATS, {
    errorPolicy: 'all', fetchPolicy: 'cache-and-network', pollInterval: 15000,
  })
  useEffect(() => { if (revision > 0) void refetch().catch(() => {}) }, [revision, refetch])
  const stats = data?.adminPayoutAccountStats ?? calculatePayoutAccountStats([])
  if (error && !data?.adminPayoutAccountStats) return <Notice tone="error" title="Statistics unavailable" action={<Button onClick={() => void refetch()}>Retry stats</Button>}>{error.message}</Notice>
  // Until the first answer the cards hold their height with placeholders; a refetch keeps the last figures.
  const pending = loading && !data

  return (
    <div aria-busy={pending || undefined}><StatStrip label="Payout account statistics">
      <Stat
        variant="bare"
        label="Pending"
        value={stats.pending}
        note={stats.pending > 0 ? 'Awaiting review' : '—'}
        loading={pending}
      />
      <Stat
        variant="bare"
        label="Approved"
        value={stats.approved}
        note={`${stats.approvalRate}% rate`}
        loading={pending}
      />
      <Stat
        variant="bare"
        label="Rejected"
        value={stats.rejected}
        note={stats.total > 0 ? `${stats.rejectionRate}%` : '—'}
        loading={pending}
      />
      <Stat
        variant="bare"
        label="Approval rate"
        value={`${stats.approvalRate}%`}
        note={`${stats.approved} of ${stats.total}`}
        loading={pending}
      />
    </StatStrip></div>
  )
}
