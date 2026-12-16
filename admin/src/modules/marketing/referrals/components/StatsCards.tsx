import { useQuery, gql } from '@apollo/client'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { referralStatsFigures, type ReferralStatsData } from '../referralsOverviewModel'

const REFERRAL_STATS_QUERY = gql`
  query ReferralStats($fromDate: String, $toDate: String) {
    referralStats(fromDate: $fromDate, toDate: $toDate) {
      totalClicks
      totalSignups
      totalAttributions
      totalEarnings
      totalSettled
      totalPending
      currency
      periodStart
      periodEnd
    }
  }
`

/** One strip of four segments carrying the six figures: the conversion rate under Signups, Settled under Earnings. */
export function ReferralStatsCards({ dateRange }: { dateRange?: { from?: string; to?: string } }) {
  const { formatAmount } = useCurrency()
  const { data, loading } = useQuery(REFERRAL_STATS_QUERY, {
    variables: { fromDate: dateRange?.from, toDate: dateRange?.to },
    errorPolicy: 'all',
  })

  const figures = referralStatsFigures(data?.referralStats as ReferralStatsData | undefined)
  const pending = loading && !data

  return (
    <StatStrip label="Referral statistics">
      <Stat variant="bare" label="Clicks" value={figures.clicks} loading={pending} />
      <Stat variant="bare" label="Signups" value={figures.signups} note={`${figures.conversionRate}% conversion`} loading={pending} />
      <Stat
        variant="bare"
        label="Earnings"
        value={formatAmount(figures.earnings, figures.currency)}
        note={`${formatAmount(figures.settled, figures.currency)} settled`}
        loading={pending}
      />
      <Stat variant="bare" label="Pending" value={formatAmount(figures.pending, figures.currency)} loading={pending} />
    </StatStrip>
  )
}
