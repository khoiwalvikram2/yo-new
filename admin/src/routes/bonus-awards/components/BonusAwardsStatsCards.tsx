import { useId, useMemo, type ReactNode } from 'react'
import { useQuery } from '@apollo/client'
import { IconAlertCircle, IconInfoCircle } from '@tabler/icons-react'
import {
  BONUS_AWARDS_PAGE_STATS_QUERY,
  BONUS_KPIS_QUERY,
  type BonusAwardsPageFiltersInput,
} from '@/lib/graphql/bonusAwardsPage'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Disclosure } from '@/ui/components/Disclosure'
import { strokeFor } from '@/ui/components/icons'
import { Notice } from '@/ui/components/Notice'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { buildCardStats, buildLedgerStats, type BonusStatDef } from '../bonusAwardsModel'
import { splitCardStats } from '../bonusAwardsLabels'
import styles from '../BonusAwardsListPage.module.css'

const NOTICE = 16

/** One legacy stat group inside Insights: its caption is the group's h2. */
function StatSection({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId()
  return (
    <section className={styles.statSection} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.statSectionTitle}>
        {title}
      </h2>
      {children}
    </section>
  )
}

function StatFigures({ stats, loading = false }: { stats: readonly BonusStatDef[]; loading?: boolean }) {
  return (
    <div className={styles.statGrid}>
      {stats.map((stat) => (
        <Stat
          key={stat.key}
          variant="bare"
          size="compact"
          label={stat.label}
          value={stat.value}
          note={stat.note}
          loading={loading}
        />
      ))}
    </div>
  )
}

export type BonusAwardsStatsCardsProps = {
  /** Same filters as the table — stats cover the full filtered set, not only the current page. */
  filters: BonusAwardsPageFiltersInput
  /** When true, ledger KPIs are hidden — they are whitelabel-wide; card stats below stay downline-scoped. */
  isAgent?: boolean
}

/** Four card figures in one strip; the ledger KPIs and every other card figure in a closed Insights disclosure. */
export function BonusAwardsStatsCards({ filters, isAgent = false }: BonusAwardsStatsCardsProps) {
  const { formatAmount, getWhitelabelBaseCurrencyCode } = useCurrency()
  const displayCurrency = getWhitelabelBaseCurrencyCode()

  const variables = useMemo(() => ({ filters }), [filters])
  const { data, loading } = useQuery(BONUS_AWARDS_PAGE_STATS_QUERY, {
    variables,
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'all',
  })

  const bonusKpiFilter = useMemo(
    () => ({
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      currency: displayCurrency,
      ...(filters.campaignId != null ? { campaignId: String(filters.campaignId) } : {}),
      ...(filters.domain?.trim() ? { domain: filters.domain.trim() } : {}),
    }),
    [filters.dateFrom, filters.dateTo, filters.campaignId, filters.domain, displayCurrency],
  )

  const { data: kpiData, loading: kpiLoading, error: kpiError } = useQuery(BONUS_KPIS_QUERY, {
    variables: { filter: bonusKpiFilter },
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'all',
    skip: isAgent,
  })

  const s = data?.bonusAwardsPageStats
  const k = kpiData?.bonusKPIs

  // The figures are static metadata, so every slot keeps its place with a placeholder until the query answers.
  const cardsPending = loading && !data
  const ledgerPending = kpiLoading && !kpiData

  const ledgerStats = buildLedgerStats(k, formatAmount, displayCurrency)
  const { strip, insights } = splitCardStats(buildCardStats(s, formatAmount, displayCurrency))

  return (
    <div className={styles.stats}>
      <StatStrip label="Bonus card summary">
        {strip.map((stat) => (
          <Stat
            key={stat.key}
            variant="bare"
            label={stat.label}
            value={stat.value}
            note={stat.note}
            loading={cardsPending}
          />
        ))}
      </StatStrip>

      <Disclosure title="Insights" summary="Period metrics and card counts">
        <div className={styles.insights}>
          <StatSection title="Period metrics (whitelabel-wide, awarded in range)">
            {isAgent ? (
              <Notice
                tone="info"
                icon={<IconInfoCircle size={NOTICE} stroke={strokeFor(NOTICE)} />}
                title="Whitelabel ledger KPIs are hidden for agent login"
              >
                These metrics aggregate all bonus awards for the whole whitelabel. The section below reflects your
                downline bonus cards only.
              </Notice>
            ) : kpiError ? (
              <Notice
                tone="error"
                live="polite"
                icon={<IconAlertCircle size={NOTICE} stroke={strokeFor(NOTICE)} />}
                title="Could not load ledger KPIs"
              >
                {kpiError.message}
              </Notice>
            ) : (
              <StatFigures stats={ledgerStats} loading={ledgerPending} />
            )}
          </StatSection>

          <StatSection title="Bonus cards (filtered list scope)">
            <StatFigures stats={insights} loading={cardsPending} />
          </StatSection>
        </div>
      </Disclosure>
    </div>
  )
}
