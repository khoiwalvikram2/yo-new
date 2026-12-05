import { useMemo } from 'react'
import { useQuery } from '@apollo/client'
import { CASINO_CUSTOM_CATEGORIES } from '@/lib/graphql/casino'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import {
  categoryStats,
  type CasinoCustomCategoriesData,
  type MainCategory,
  type TypeFilter,
} from '../categoriesManagementModel'

export interface CategoryStatsCardsProps {
  mainCategory: MainCategory
  typeFilter: TypeFilter
}

export function CategoryStatsCards({ mainCategory, typeFilter }: CategoryStatsCardsProps) {
  const { data, loading } = useQuery<CasinoCustomCategoriesData>(CASINO_CUSTOM_CATEGORIES, {
    variables: { mainCategory },
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'all',
  })

  const stats = useMemo(
    () => categoryStats(data?.casinoCustomCategories ?? [], typeFilter),
    [data, typeFilter],
  )

  const pending = loading && !data

  // One strip of four segments; each marks itself busy while it waits.
  return (
    <StatStrip label="Category statistics">
      <Stat
        variant="bare"
        label="Total categories"
        value={stats.totalCategories}
        note={`${stats.activeCategories} active, ${stats.inactiveCategories} inactive`}
        loading={pending}
      />
      <Stat
        variant="bare"
        label="Total games"
        value={stats.totalGames}
        note={`Across ${stats.totalCategories} ${stats.totalCategories === 1 ? 'category' : 'categories'}`}
        loading={pending}
      />
      <Stat
        variant="bare"
        label="Featured"
        value={stats.featuredCount}
        note={`${stats.topCount} top`}
        loading={pending}
      />
      <Stat
        variant="bare"
        label="Active rate"
        value={`${stats.activeRate}%`}
        note={`${stats.activeCategories} of ${stats.totalCategories}`}
        loading={pending}
      />
    </StatStrip>
  )
}
