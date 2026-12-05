import { useQuery } from '@apollo/client'
import { LIST_SPORTS } from '@/lib/graphql/sports'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
export function SportsStatsCards() {
  const { data, loading } = useQuery<{ sports: { status?: string }[] }>(LIST_SPORTS, { errorPolicy: 'all' })
  const sports = data?.sports || []
  const active = sports.filter(s => s.status === 'active' || s.status === 'ACTIVE').length
  const suspended = sports.length - active
  const rate = sports.length ? Math.round(active / sports.length * 100) : 0
  // Until the first answer the cards hold their height with placeholders; a refetch keeps the last figures.
  const pending = loading && !data
  return <StatStrip label="Sports figures">
    <Stat variant="bare" label="Total sports" value={sports.length} note={active + ' active, ' + suspended + ' suspended'} loading={pending} />
    <Stat variant="bare" label="Active sports" value={active} note={'of ' + sports.length + ' total'} loading={pending} />
    <Stat variant="bare" label="Suspended" value={suspended} note={sports.length ? Math.round(suspended / sports.length * 100) + '% of total' : undefined} loading={pending} />
    <Stat variant="bare" label="Active rate" value={rate + '%'} note={active + ' of ' + sports.length} loading={pending} />
  </StatStrip>
}
