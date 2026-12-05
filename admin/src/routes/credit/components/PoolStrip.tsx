import { useQuery } from '@apollo/client'
import { CHIP_DOWNLINE_QUERY, CHIP_READ_OPTIONS, useChipFormat, type ChipDownlineData, type ChipDownlineVariables, type ChipPool } from '@/modules/chips'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'

/** The root accounts' first page, as the pool figures and the root accounts table both read it. */
const ROOT_DOWNLINE_VARIABLES: ChipDownlineVariables = { parentAgentId: null, query: null, accountType: null, offset: 0, limit: 20 }

interface PoolStripProps {
  pool: ChipPool | null
  loading: boolean
  label: string
}

/**
 * The whitelabel pool's four figures (the ones ChipPoolFigures shows) as one strip of segments, the page grammar's
 * stat strip. Each figure's definition is its tooltip rather than a wrapped line under it.
 */
export function PoolStrip({ pool, loading, label }: PoolStripProps) {
  const format = useChipFormat(pool?.currency)
  const pending = loading && !pool
  const roots = useQuery<ChipDownlineData, ChipDownlineVariables>(CHIP_DOWNLINE_QUERY, { ...CHIP_READ_OPTIONS, variables: ROOT_DOWNLINE_VARIABLES })
  const totals = roots.data?.agents?.chipDownline?.totals
  const givenOut = totals ? totals.balance + totals.downlineBalance : undefined
  const figures = [
    { key: 'limit', label: 'Pool limit', value: pool?.creditLimit, about: 'The whitelabel credit pool', pending },
    { key: 'used', label: 'Pool used', value: pool?.used, about: 'Player deposits and withdrawals, bonus cash and chips out', pending },
    { key: 'available', label: 'Available', value: pool?.available, about: 'Free to deposit: pool limit − pool used', pending },
    { key: 'givenOut', label: 'Given out', value: givenOut, about: 'Chips held by root accounts and their downline', pending: roots.loading && !totals },
  ]
  return (
    <StatStrip label={label}>
      {figures.map((figure) => (
        <Stat key={figure.key} variant="bare" data-figure={figure.key} label={figure.label} tooltip={figure.about}
          loading={figure.pending} value={figure.value === undefined || figure.value === null ? '—' : format(figure.value)} />
      ))}
    </StatStrip>
  )
}
