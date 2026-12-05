import type { LiveMetric, LiveStatsTrends } from './liveWorkspaceStatsModel'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Disclosure } from '@/ui/components/Disclosure'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { StatusPill } from '@/ui/components/StatusPill'
import type { LiveFeature } from './LiveWorkspace'
import { formatLiveMetric, liveMetrics } from './liveWorkspaceStatsModel'
import styles from './LiveWorkspace.module.css'

export interface LiveStatsProps {
  dashboard: unknown
  trends: LiveStatsTrends | null
  /** Before the first snapshot: the feature's figures as placeholders, so the strip is there from the start. */
  loading?: boolean
}

/** A strip holds at most four figures; the rest wait under it in Insights, closed until asked for. */
const STRIP_SEGMENTS = 4

/** The live figures as one stat strip of bare segments (no glyphs), each with its trend, quality or what it
 *  covers on the line under it; a fifth and later figure sits in the Insights disclosure under the strip. */
export function LiveWorkspaceStats({ feature, dashboard, trends, windowMins, canViewFinance = true, loading = false,
}: LiveStatsProps & { feature: LiveFeature; windowMins?: number; canViewFinance?: boolean }) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()
  const metrics = loading
    ? liveMetrics(feature, { kpis: {} }, null, windowMins)
    : liveMetrics(feature, dashboard, trends, windowMins)
  if (!metrics.length) return null
  const money = (amount: number) => canViewFinance ? formatAmount(convertFromWhitelabelCurrency(amount)) : '••••'
  // Without a trend or a quality reading a figure still says what it covers.
  const context = feature === 'casino' ? `Last ${windowMins ?? 10}m` : 'Open bets'
  const segment = (metric: LiveMetric) => (
    <Stat key={metric.key} variant="bare" className={styles.stat} label={metric.label} loading={loading}
      value={formatLiveMetric(metric, money)} tooltip={metric.tooltip} delta={metric.quality ? undefined : metric.delta}
      note={metric.quality ? <StatusPill tone={metric.quality.tone}>{metric.quality.label}</StatusPill>
        : metric.delta ? undefined : context} />
  )
  const strip = metrics.slice(0, STRIP_SEGMENTS)
  const more = metrics.slice(STRIP_SEGMENTS)
  return (
    <section className={styles.statsSection} aria-label={`${feature} live statistics`}>
      <StatStrip label={`${feature} live figures`}>{strip.map(segment)}</StatStrip>
      {more.length ? (
        <div className={styles.insights}>
          <Disclosure title="Insights" summary={more.map((metric) => metric.label).join(' · ')}>
            <StatStrip label={`More ${feature} live figures`}>{more.map(segment)}</StatStrip>
          </Disclosure>
        </div>
      ) : null}
    </section>
  )
}
