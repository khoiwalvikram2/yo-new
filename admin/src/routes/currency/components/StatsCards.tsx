import type { Currency } from '@/shared/types/currency'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { currencyStats } from '../currencyManagementModel'

interface StatsCardsProps {
  currencies: Currency[]
  activeCurrencies: Currency[]
  inactiveCurrencies: Currency[]
  loading?: boolean
}

/* The four legacy figures over every currency (the filters do not touch them), as one strip. The legacy
   Active Rate bar never rendered, so no Meter replaces it. */
export function StatsCards({
  currencies,
  activeCurrencies,
  inactiveCurrencies,
  loading,
}: StatsCardsProps) {
  const stats = currencyStats(currencies, activeCurrencies, inactiveCurrencies)
  // The list is empty until the first answer; a refetch keeps the figures it has instead of blanking them.
  const pending = Boolean(loading) && currencies.length === 0

  return (
    <StatStrip label="Currency statistics">
      <Stat
        variant="bare"
        label="Total currencies"
        value={stats.total}
        note={`${stats.active} active, ${stats.inactive} inactive`}
        loading={pending}
      />
      <Stat variant="bare" label="Exchange rates" value={stats.withRates} note={`${stats.missingRates} missing`} loading={pending} />
      <Stat
        variant="bare"
        label="Active currencies"
        value={stats.active}
        note={`${stats.activeWithRates} with rates`}
        loading={pending}
      />
      <Stat
        variant="bare"
        label="Active rate"
        value={`${stats.activeRate}%`}
        note={`${stats.active} of ${stats.total}`}
        loading={pending}
      />
    </StatStrip>
  )
}
