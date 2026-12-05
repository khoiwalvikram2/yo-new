import { useMemo } from 'react'
import type { Matka } from '@/modules/matka/types'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { coreTotalsFrom, percentage, type CoreTotals } from '../matkaManagementModel'

interface StatsCardsProps {
  matkas?: Matka[]
  totals?: CoreTotals
}

/** The catalog's four figures as one strip of segments. */
export function StatsCards({ matkas, totals }: StatsCardsProps) {
  const stats = useMemo(() => totals ?? coreTotalsFrom(matkas ?? []), [matkas, totals])

  return (
    <StatStrip label="Matka catalog summary">
      <Stat variant="bare" label="Total matkas" value={stats.total.toLocaleString()} note={`${stats.active} active`} />
      <Stat variant="bare" label="Active" value={stats.active.toLocaleString()} note={`${percentage(stats.active, stats.total)} of total`} />
      <Stat variant="bare" label="Inactive" value={stats.inactive.toLocaleString()} note={percentage(stats.inactive, stats.total)} />
      <Stat variant="bare" label="Suspended" value={stats.suspended.toLocaleString()} note={percentage(stats.suspended, stats.total)} />
    </StatStrip>
  )
}
