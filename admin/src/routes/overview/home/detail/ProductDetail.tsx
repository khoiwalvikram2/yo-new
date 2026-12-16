import { IconChartBar } from '@tabler/icons-react'
import { EmptyState } from '@/ui/components/EmptyState'
import { count, plural } from '../../components/insightFormat'
import { hold, val, type PacePoint } from '../paceModel'
import { ChangeLine, Figures, Hero, ListState, Section, SlotChart } from './detailShared'
import { pct, perSlot, previousPoint, quietToday, runningTotal, useMoneyWords, type DetailCtx } from './detailModel'

type ProductId = 'sports' | 'casino' | 'matka'
const GGR_FIELD = { sports: 'sportsGGR', casino: 'casinoGGR', matka: 'matkaGGR' } as const

/** One product (mockup BUILD.product): its GGR and change, turnover, hold and players, and its GGR slot by slot.
 *  Without money access the GGR is null: the drawer shows its bets and players only. */
export function ProductDetail({ ctx, id }: { ctx: DetailCtx; id: ProductId }) {
  const { money, compact } = useMoneyWords()
  const pace = ctx.data.pace.data
  if (!pace) return <ListState loading={ctx.data.pace.loading} error={ctx.data.pace.error ?? true} empty={false} emptyTitle="" />
  const field = GGR_FIELD[id]
  const row = pace.current.products.find((p) => p.product.toLowerCase() === id)
  const ggr = val(row?.ggr) ?? val(pace.current.totals[field])
  const prev = val(previousPoint(ctx)?.[field])
  const turnover = val(row?.turnover)
  const players = row?.players ?? 0
  const bets = row?.bets ?? 0

  if (quietToday(ctx, [bets, ggr])) {
    return (
      <>
        <Hero value={ggr === null ? '0' : money(0)} muted>{ggr === null || prev === null ? 'No bets yet today' : `${ctx.words.prev}: ${money(prev)}`}</Hero>
        <EmptyState inset="none" icon={<IconChartBar size={20} stroke={1.75} />} title="No settled bets yet today" />
      </>
    )
  }
  if (ggr === null) {
    return (
      <>
        <Hero value={plural(bets, 'bet')} />
        <Figures items={[{ label: 'Players', value: count(players) }]} />
      </>
    )
  }

  const series = (points: readonly PacePoint[]) => runningTotal(points.map((p) => val(p[field]) ?? 0))
  const h = hold(ggr, turnover)
  return (
    <>
      <Hero value={money(ggr)}>
        <ChangeLine cur={ggr} prev={prev} vs={ctx.words.vs} format={(v) => money(v)} />
      </Hero>
      <Figures
        items={[
          turnover !== null && { label: 'Turnover', value: money(turnover) },
          h !== null && { label: 'Hold', value: pct(h) },
          { label: 'Players', value: count(players) },
        ]}
      />
      <Section title={`GGR, ${perSlot(ctx).toLowerCase()}`}>
        <SlotChart ctx={ctx} label={`${id} GGR, running total`} cur={series(pace.current.points)} prev={series(pace.previous.points)} format={(v) => money(v)} tick={compact} />
      </Section>
    </>
  )
}
