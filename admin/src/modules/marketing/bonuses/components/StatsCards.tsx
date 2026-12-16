import { useMemo } from 'react'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { activeShareNote, bonusCampaignStats, pausedShareNote } from '../bonusesListModel'

type CampaignItem = { status?: string; budgetNumeric?: string | number | null; endDate?: string | null }

interface StatsCardsProps {
  campaigns: CampaignItem[]
  loading?: boolean
}

/** The page's one stat strip: the four figures the campaign cards showed. */
export function StatsCards({ campaigns, loading }: StatsCardsProps) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()

  const stats = useMemo(() => bonusCampaignStats(campaigns), [campaigns])

  // The list is empty until the first answer; a refetch keeps the figures it has instead of blanking them.
  const pending = Boolean(loading) && campaigns.length === 0

  return (
    <StatStrip label="Bonus campaign statistics">
      <Stat variant="bare" label="Active" value={stats.active} note={activeShareNote(stats)} loading={pending} />
      <Stat variant="bare" label="Draft" value={stats.draft} note={`${stats.draft} drafts, ${stats.total} total`} loading={pending} />
      <Stat variant="bare" label="Paused" value={stats.paused} note={pausedShareNote(stats)} loading={pending} />
      <Stat
        variant="bare"
        label="Total budget"
        value={formatAmount(convertFromWhitelabelCurrency(stats.totalBudget))}
        note={`${stats.total} campaigns`}
        loading={pending}
      />
    </StatStrip>
  )
}
