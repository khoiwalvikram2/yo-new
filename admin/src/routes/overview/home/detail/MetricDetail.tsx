import { useQuery } from '@apollo/client'
import { glyph } from '../blocks/parts'
import { BarList } from '@/ui/charts/BarList'
import { EmptyState } from '@/ui/components/EmptyState'
import { plural } from '../../components/insightFormat'
import { DASHBOARD_RUN_RATE_QUERY } from '../../graphql'
import { projectMonth } from './runRate'
import { activeProducts, hold, val, type PacePoint } from '../paceModel'
import { PRODUCT_NAMES } from './detailHead'
import { ChangeLine, Figures, Hero, ListState, Note, Section, SlotChart } from './detailShared'
import styles from './detail.module.css'
import { pct, perSlot, previousPoint, quietToday, runningTotal, useMoneyWords, type DetailCtx } from './detailModel'

type MetricId = 'ngr' | 'ggr' | 'turnover' | 'hold' | 'bonus'

const DEFINITIONS: Record<MetricId, string> = {
  ngr: 'NGR is the GGR from cash bets: bets paid with bonus money are left out.',
  ggr: 'GGR is stakes minus payouts, on settled bets.',
  turnover: 'Turnover is the stakes of settled bets.',
  hold: 'Hold is GGR ÷ turnover: of every 100 staked, what the house kept.',
  bonus: 'Bonus GGR is the GGR from bets paid with bonus money. It is the gap between GGR and NGR.',
}

/** One figure of a pace point; Bonus GGR is GGR less NGR, Hold is GGR ÷ turnover. */
function metricOf(p: PacePoint | undefined, id: MetricId): number | null {
  if (!p) return null
  if (id === 'hold') return hold(p.ggr, p.turnover)
  if (id === 'bonus') {
    const g = val(p.ggr)
    const n = val(p.ngr)
    return g === null || n === null ? null : g - n
  }
  return val(p[id])
}

/** "This month at this pace" for GGR and Turnover (mockup paceSection): so far, at this pace, last month to the same
 *  day, the days gone and the change. Hidden while loading, on error (no reporting read) or without a month. */
function RunRate({ ctx, id }: { ctx: DetailCtx; id: 'ggr' | 'turnover' }) {
  const { money } = useMoneyWords()
  const { data } = useQuery(DASHBOARD_RUN_RATE_QUERY, { variables: { dateRange: ctx.dateRange }, errorPolicy: 'all' })
  const m = data?.dashboardTimeTab?.month
  if (!m) return null
  const value = Number(id === 'ggr' ? m.ggr : m.turnover)
  const previous = Number(id === 'ggr' ? m.previousGgr : m.previousTurnover)
  if (!Number.isFinite(value) || !Number.isFinite(previous)) return null
  const monthShort = new Date(`${m.month}-01T00:00:00Z`).toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' })
  return (
    <Section title="This month at this pace">
      <Figures items={[
        { label: 'So far', value: money(value), sub: `${m.daysElapsed} of ${m.daysInMonth} days` },
        { label: 'At this pace', value: money(projectMonth(value, m.daysElapsed, m.daysInMonth)), sub: `By ${m.daysInMonth} ${monthShort}` },
        { label: 'Last month', value: money(previous), sub: `By day ${m.daysElapsed}` },
      ]} />
      <div className={styles.mtrack} role="img" aria-label={`${m.daysElapsed} of ${m.daysInMonth} days gone`}>
        <i style={{ width: `${Math.min(100, (m.daysElapsed / Math.max(1, m.daysInMonth)) * 100)}%` }} />
      </div>
      <div className={styles.sub}><ChangeLine cur={value} prev={previous} vs="vs last month by the same day" format={(v) => money(v)} /></div>
      <Note>At this pace is arithmetic, not a forecast: month to date ÷ days gone × days in the month.</Note>
    </Section>
  )
}

/** NGR, GGR, Turnover, Hold or Bonus GGR (mockup BUILD.metric): value and change, the period slot by slot against
 *  the comparison, the split by product and what the figure means. */
export function MetricDetail({ ctx, id }: { ctx: DetailCtx; id: MetricId }) {
  const { money, compact } = useMoneyWords()
  const pace = ctx.data.pace.data
  if (!pace) return <ListState loading={ctx.data.pace.loading} error={ctx.data.pace.error ?? true} empty={false} emptyTitle="" />
  const isHold = id === 'hold'
  const fmt = isHold ? pct : (v: number) => money(v)
  const totals = pace.current.totals
  const cur = metricOf(totals, id)
  const prev = metricOf(previousPoint(ctx), id)
  // The month's pace shows on a quiet day too: the month has days in it even when today has none yet.
  const runRate = id === 'ggr' || id === 'turnover' ? <RunRate ctx={ctx} id={id} /> : null

  if (quietToday(ctx, [totals.turnover, totals.ggr, totals.ngr])) {
    return (
      <>
        <Hero value={isHold ? '—' : money(0)} muted>{`${ctx.words.prev}: ${prev === null ? '—' : fmt(prev)}`}</Hero>
        <EmptyState inset="none" icon={glyph('chart')} title="Nothing settled yet today" description="This fills in as bets settle." />
        {runRate}
        <Note>{DEFINITIONS[id]}</Note>
      </>
    )
  }

  const products = activeProducts(pace)
    .filter((p) => p.product.toLowerCase() in PRODUCT_NAMES)
    .map((p) => {
      const key = p.product.toLowerCase() as keyof typeof PRODUCT_NAMES
      const value = id === 'turnover' ? val(p.turnover) : isHold ? hold(p.ggr, p.turnover) : val(p.ggr)
      const turnover = val(p.turnover)
      const sub = id === 'turnover'
        ? `${turnover !== null && val(totals.turnover) ? `${pct((turnover / Number(totals.turnover)) * 100)} of turnover · ` : ''}${plural(p.players, 'player')}`
        : `${turnover !== null ? `Turnover ${money(turnover)} · ` : ''}${plural(p.players, 'player')}`
      return { key, label: PRODUCT_NAMES[key], value, sub }
    })
    .flatMap((r) => (r.value === null ? [] : [{ ...r, value: r.value }]))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))

  const series = (points: readonly PacePoint[]) => runningTotal(points.map((p) => metricOf(p, id) ?? 0))

  return (
    <>
      <Hero value={cur === null ? '—' : fmt(cur)}>
        <ChangeLine cur={cur} prev={prev} vs={ctx.words.vs} format={(v) => money(v)} points={isHold} />
      </Hero>
      {isHold ? null : (
        <Section title={perSlot(ctx)}>
          <SlotChart ctx={ctx} label={`${id === 'ngr' ? 'NGR' : id === 'bonus' ? 'Bonus GGR' : id === 'ggr' ? 'GGR' : 'Turnover'}, running total`} cur={series(pace.current.points)} prev={series(pace.previous.points)} format={(v) => money(v)} tick={compact} />
        </Section>
      )}
      {id !== 'bonus' && products.length ? (
        <Section title={id === 'ngr' ? 'GGR by product' : 'By product'}>
          <BarList
            label={id === 'ngr' ? 'GGR by product' : `${id === 'hold' ? 'Hold' : id === 'ggr' ? 'GGR' : 'Turnover'} by product`}
            rows={products}
            format={fmt}
            onOpen={ctx.gates.products ? (key) => ctx.open(`product:${key as keyof typeof PRODUCT_NAMES}`) : undefined}
          />
        </Section>
      ) : null}
      {runRate}
      <Note>{DEFINITIONS[id]}</Note>
    </>
  )
}
