import { useEffect } from 'react'
import { useQuery } from '@apollo/client'
import { SPORTS_RESULT_STATS } from '../../../../modules/sports/results/graphql'
import { Notice } from '@/ui/components/Notice'
import { Button } from '@/ui/components/Button'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { manualResultStatCards, type ManualResultStats } from '../manualResultsModel'

/** The four result figures as one strip of bare segments, each with its legacy note (today, share, fancy). */
export function StatsCards({ revision = 0 }: { revision?: number }) {
  const { data, loading, error, refetch } = useQuery<{ sportsResultStats: ManualResultStats }>(SPORTS_RESULT_STATS, {
    errorPolicy: 'all', fetchPolicy: 'cache-and-network', pollInterval: 30000,
  })
  useEffect(() => { if (revision > 0) void refetch().catch(() => {}) }, [revision, refetch])
  const stats = data?.sportsResultStats ?? { total: 0, today: 0, exchange: 0, bookmaker: 0, fancy: 0, rolledBack: 0 }
  const cards = manualResultStatCards(stats)
  if (error && !data?.sportsResultStats) return <Notice tone="error" title="Statistics unavailable" action={<Button onClick={() => void refetch()}>Retry stats</Button>}>{error.message}</Notice>

  // Until the first answer the figures hold their height with placeholders; a refetch keeps the last figures.
  const pending = loading && !data

  return (
    <StatStrip label="Result statistics">
      {cards.map((card) => (
        <Stat key={card.key} variant="bare" label={card.label} value={card.value} note={card.note} loading={pending} />
      ))}
    </StatStrip>
  )
}
