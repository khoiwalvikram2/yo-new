import { useMemo } from 'react'
import { useMatkaResults } from '../../../../modules/matka/results'
import type { MatkaResult } from '../../../../modules/matka/results/types'
import { formatInTimeZone, DEFAULT_ADMIN_TZ } from '@/shared/utils/date'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { computeMatkaResultStats, matkaResultStatCards } from '../matkaResultsModel'

/** The four result figures as one strip of segments. */
export function StatsCards() {
  // Independent of the page filters: the first 1,000 results feed the figures, as before.
  const { data, loading } = useMatkaResults({ limit: 1000 })
  const results: MatkaResult[] = useMemo(() => data?.matkaResults?.items ?? [], [data?.matkaResults?.items])

  const stats = useMemo(
    () => computeMatkaResultStats(results, formatInTimeZone(new Date(), 'yyyy-MM-dd', DEFAULT_ADMIN_TZ)),
    [results],
  )

  // Until the first answer the segments hold their height with placeholders; a refetch keeps the last figures.
  const pending = loading && !data

  return (
    <StatStrip label="Matka result statistics">
      {matkaResultStatCards(stats).map((card) => (
        <Stat key={card.key} variant="bare" label={card.label} value={card.value} note={card.note} loading={pending} />
      ))}
    </StatStrip>
  )
}
