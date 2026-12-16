import { IconShieldCheck } from '@tabler/icons-react'
import { BarList } from '@/ui/charts/BarList'
import { EmptyState } from '@/ui/components/EmptyState'
import { count, plural } from '../../components/insightFormat'
import { Figures, Hero, ListState, Row, Rows, Section } from './detailShared'
import { pct, timeOf, useDrill, useMoneyWords, type DetailCtx } from './detailModel'

const SHOWN = 8

/** The open book now (mockup BUILD.risk): what the house pays at worst, split by market, and the biggest events. */
export function RiskDetail({ ctx }: { ctx: DetailCtx }) {
  const { money } = useMoneyWords()
  const ins = ctx.data.insights.data
  const markets = ctx.data.exposure.data?.markets ?? []
  if (!ins && !ctx.data.exposure.data) {
    const { insights, exposure } = ctx.data
    return <ListState loading={insights.loading || exposure.loading} error={insights.error ?? exposure.error ?? true} empty={false} emptyTitle="" />
  }
  const total = ins?.openExposure ?? markets.reduce((s, m) => s + m.amount, 0)
  if (!total) return <EmptyState inset="none" tone="ok" icon={<IconShieldCheck size={20} stroke={1.75} />} title="No open bets" description="Nothing is at risk right now." />
  const events = ins?.riskEvents ?? []

  return (
    <>
      <Hero value={money(total)}>What the house pays if every open bet wins at its worst outcome</Hero>
      {markets.length ? (
        <Section title="By market">
          <BarList
            label="Open liability by market"
            rows={markets.map((m) => ({ key: m.key, label: m.label, value: m.amount, sub: `${pct((m.amount / total) * 100)} of open` }))}
            format={(v) => money(v)}
          />
        </Section>
      ) : null}
      {events.length ? (
        <Section title="Biggest events">
          <Rows label="Biggest events">
            {events.slice(0, SHOWN).map((ev) => (
              <Row
                key={ev.key}
                primary={ev.label}
                amount={money(ev.exposure)}
                secondary={[ev.detail, plural(ev.bets, 'bet')].filter(Boolean).join(' · ')}
                aside={ev.startsAt && Date.parse(ev.startsAt) > Date.now() ? `Starts ${timeOf(ev.startsAt)}` : null}
                onOpen={() => ctx.open(`event:${ev.key}`)}
              />
            ))}
          </Rows>
        </Section>
      ) : null}
    </>
  )
}

/** One event or Matka draw (mockup BUILD.event): its liability, bets, players and share of the open book, and its
 *  biggest open bets. No per-outcome book exists in the API, so none is shown. */
export function EventDetail({ ctx, id }: { ctx: DetailCtx; id: string }) {
  const { money, drill: drillMoney } = useMoneyWords()
  const ev = ctx.data.insights.data?.riskEvents.find((e) => e.key === id)
  // A risk event's key is "sports:<event id>" or "matka:<matka id>:<draw day>:<session>", as the bets drill takes them.
  const [product, ...rest] = id.split(':')
  const arg = product === 'matka' ? `draw:${rest.join(':')}` : `event:${rest.join(':')}`
  // shortcut: the drill lists the latest 50 open bets and the biggest of those are shown; an order argument on the
  // drill would make it exact past 50.
  const drill = useDrill(ctx, 'bets', arg, 50)
  const open = ctx.data.insights.data?.openExposure

  const bets = (drill.d?.rows ?? [])
    .map((row) => ({ row, exposure: Number(drill.cell(row, 'exposure')) || 0 }))
    .sort((a, b) => b.exposure - a.exposure)
    .slice(0, SHOWN)
  const strip = (detail: string | null) => (detail && ev && detail.startsWith(`${ev.label} · `) ? detail.slice(ev.label.length + 3) : detail)

  return (
    <>
      {ev ? (
        <>
          <Hero value={money(ev.exposure)}>Worst case for the house</Hero>
          <Figures
            items={[
              { label: 'Bets', value: count(ev.bets) },
              { label: 'Players', value: count(ev.players) },
              !!open && { label: 'Share of open', value: pct((ev.exposure / open) * 100) },
            ]}
          />
        </>
      ) : ctx.data.insights.loading ? null : (
        <EmptyState inset="none" title="Nothing open on this now" description="Its bets have settled or it has left the biggest events." />
      )}
      <Section title="Biggest open bets">
        <ListState loading={drill.loading} error={drill.error} empty={!!drill.d && !bets.length} emptyTitle="No open bets" />
        {bets.length ? (
          <Rows label="Biggest open bets">
            {bets.map(({ row }) => (
              <Row
                key={row.id}
                primary={drill.cell(row, 'username') ?? '—'}
                amount={drillMoney(drill.cell(row, 'exposure'), row.currency)}
                secondary={strip(drill.cell(row, 'detail'))}
                onOpen={row.playerId !== null && !ctx.crossSite ? () => ctx.open(`player:${row.playerId}`) : undefined}
              />
            ))}
          </Rows>
        ) : null}
      </Section>
    </>
  )
}
