import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import type { EventsStats as EventsStatsValues } from '../eventsPageModel'

interface EventsStatsProps {
  stats: EventsStatsValues
  /** The liability total, already converted and shortened (K / M) by the page. */
  liability: string
}

/** The legacy header's five figures in one strip of four, over the events the filters leave: the events with a
 *  bet in the last hour ride on the line under the bets. */
export function EventsStats({ stats, liability }: EventsStatsProps) {
  return (
    <StatStrip label="Event statistics">
      <Stat variant="bare" label="Live" value={String(stats.liveEvents)} />
      <Stat variant="bare" label="Markets" value={stats.totalMarkets.toLocaleString()} />
      <Stat
        variant="bare"
        label="Bets"
        value={stats.totalBets.toLocaleString()}
        note={`${stats.recentActivity} active in the last hour`}
      />
      <Stat variant="bare" label="Liability" value={liability} />
    </StatStrip>
  )
}
