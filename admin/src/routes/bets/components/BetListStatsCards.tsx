import { useMemo } from 'react'
import { useQuery, gql } from '@apollo/client'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import type { BetDomain, BetsPageFilters } from '@/lib/graphql/bets'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { betHeadline, betHeadlineLabels, betProductStats, type BetsPageTotals } from '../betListModel'

const BETS_PAGE_TOTALS_QUERY = gql`
  query BetsPageTotals($filters: BetsPageFilters) {
    betsPageTotals(filters: $filters) {
      totalAll
      totalSports
      totalCasino
      totalMatka
      totalStake
      totalStakeSports
      totalStakeCasino
      totalStakeMatka
    }
  }
`

export type BetListStatsCardsProps = {
  /** Same payload as `betsPage` — stats match the filter bar + table. */
  filters: BetsPageFilters
  /** Domain tab: headline count + stake match the table scope. */
  domain: BetDomain
}

/** The page's one stat strip: the bets in scope (their stake on the line under the count), then each domain's. */
export function BetListStatsCards({ filters, domain }: BetListStatsCardsProps) {
  const { formatAmount } = useCurrency()
  const variables = useMemo(() => ({ filters }), [filters])
  const { data, loading } = useQuery(BETS_PAGE_TOTALS_QUERY, {
    variables,
    fetchPolicy: 'cache-and-network',
  })

  // A product switched off for the whitelabel has no count card (owner 2026-12-10).
  const products = betProductStats(useModulesOff())
  const totalsData: BetsPageTotals | undefined = data?.betsPageTotals
  const headline = betHeadline(totalsData, domain)
  const labels = betHeadlineLabels(domain)
  // A refetch keeps the figures on screen; only the first answer for these filters shows placeholders.
  const pending = loading && !data

  return (
    <StatStrip label="Bet statistics">
      <Stat
        variant="bare"
        label={labels.count}
        value={headline.count.toLocaleString()}
        note={`${labels.stake} ${formatAmount(headline.stake)}`}
        loading={pending}
      />
      {products.includes('sports') ? <Stat variant="bare" label="Sports" value={(totalsData?.totalSports ?? 0).toLocaleString()} loading={pending} /> : null}
      {products.includes('casino') ? <Stat variant="bare" label="Casino" value={(totalsData?.totalCasino ?? 0).toLocaleString()} loading={pending} /> : null}
      {products.includes('matka') ? <Stat variant="bare" label="Matka" value={(totalsData?.totalMatka ?? 0).toLocaleString()} loading={pending} /> : null}
    </StatStrip>
  )
}
