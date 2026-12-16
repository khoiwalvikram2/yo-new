import { gql, useQuery } from '@apollo/client'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { whitelabelStats, type WhitelabelStatsItem } from '../whitelabelsListModel'

const WL_QUERY = gql`
  query Whitelabels {
    whitelabels {
      id
      name
      domain
      sharingRates {
        domain
        rate
      }
      status
      creditLimit
      creditUsed
      creditAvailable
    }
  }
`

interface WhitelabelStatsData {
  whitelabels: WhitelabelStatsItem[]
}

/* The four figures as one strip of segments (the page grammar), no icons. Credit Usage's meter drew the same
   percentage again, so the segment keeps the figure and the used / limit line under it. */
export function WhitelabelsStatsCards() {
  const { formatAmount } = useCurrency()
  const { data, loading } = useQuery<WhitelabelStatsData>(WL_QUERY, { errorPolicy: 'all' })
  const stats = whitelabelStats(data?.whitelabels ?? [])
  // A refetch keeps the figures on screen; only the first answer shows placeholders.
  const pending = loading && !data

  return (
    <div aria-busy={pending || undefined}>
      <StatStrip label="Whitelabel statistics">
        <Stat
          variant="bare"
          label="Total whitelabels"
          value={stats.totalWhitelabels}
          note={`${stats.activeWhitelabels} active, ${stats.inactiveWhitelabels} inactive`}
          loading={pending}
        />
        <Stat
          variant="bare"
          label="Total domains"
          value={stats.totalDomains}
          note={`${stats.primaryDomains} primary, ${stats.extraDomains} extra`}
          loading={pending}
        />
        <Stat
          variant="bare"
          label="Credit usage"
          value={`${stats.creditUtilization}%`}
          note={`${formatAmount(stats.totalCreditUsed)} / ${formatAmount(stats.totalCreditLimit)}`}
          loading={pending}
        />
        <Stat
          variant="bare"
          label="Active rate"
          value={`${stats.activeRate}%`}
          note={`${stats.activeWhitelabels} of ${stats.totalWhitelabels}`}
          loading={pending}
        />
      </StatStrip>
    </div>
  )
}
