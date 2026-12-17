import { BarList } from '@/ui/charts/BarList'
import { LineChart } from '@/ui/charts/LineChart'
import { ROUTES } from '@/shared/core/constants'
import { yTicks } from '../homeModel'
import { activeProducts, hold, quiet, sameTimeChange, val, type PaceKey } from '../paceModel'
import { useOverview } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import type { DetailKey } from '../detail/detailKeys'
import { BlockCard, CardLink, Delta, EmptyBlock, Failed, Fig, Legend, glyph, productName, sparse, useSlots } from './parts'
import s from './blocks.module.css'

const GGR_KEY: Record<string, PaceKey> = { sports: 'sportsGGR', casino: 'casinoGGR', matka: 'matkaGGR' }
const pct = (v: number | null, d = 1) => (v === null ? '—' : `${v.toFixed(d)}%`)

/** Products: GGR by product as bars, one line of turnover, hold and players each; a single product shows its four
 *  figures and its own GGR per hour or day. Without money rights the bars count players. */
export function ProductsCard() {
  const { data, words, running, preset, money, short, count } = useOverview()
  const openDetail = useOpenDetail()
  const { data: pace, loading } = data.pace
  const slots = useSlots(pace)
  const link = <CardLink to={ROUTES.REPORTING_PNL}>Reports</CardLink>
  if (!pace || !slots) return <BlockCard title="Products" icon="products" busy={loading} link={link}>{loading ? null : <Failed />}</BlockCard>
  const rows = activeProducts(pace)
  const hushed = running && quiet(pace.current.totals, ['turnover', 'ggr', 'bets'])
  if (hushed || rows.length === 0) {
    const before = pace.previous.products.filter((p) => val(p.ggr) !== null)
    const sub = before.length ? `${words.prevName}'s GGR: ${before.map((p) => `${productName(p.product)} ${money(val(p.ggr) ?? 0)}`).join(' · ')}` : undefined
    return (
      <BlockCard title="Products" icon="products" link={link}>
        <EmptyBlock icon={glyph('chart')} title={preset === 'today' ? 'No settled bets yet today' : 'No settled bets in this period'} sub={sub} />
      </BlockCard>
    )
  }
  const open = (p: string) => openDetail(`product:${p}` as DetailKey)

  if (rows.length === 1) {
    const r = rows[0]
    const key = GGR_KEY[r.product]
    const now = pace.current.points.map((p) => val(p[key] as number | null) ?? 0)
    const then = pace.previous.points.map((p) => val(p[key] as number | null) ?? 0)
    const names = then.length >= now.length ? slots.prev : slots.cur
    const unit = pace.bucket === 'HOUR' ? 'hour' : 'day'
    return (
      <BlockCard title="Products" icon="products" link={<CardLink to={`/reporting/${r.product}`}>{`${productName(r.product)} report`}</CardLink>} split>
        <div className={s.grid2}>
          <Fig label="Turnover" value={r.turnover === null ? '—' : money(r.turnover)} open={`product:${r.product}` as DetailKey} />
          <Fig label="GGR" value={r.ggr === null ? '—' : money(r.ggr)} open={`product:${r.product}` as DetailKey}
            sub={<Delta change={sameTimeChange(r.ggr, pace.previousSameTime[key] as number | null)} kind="money" />} />
          <Fig label="Hold" value={pct(hold(r.ggr, r.turnover))} />
          <Fig label="Players" value={count(r.players)} />
        </div>
        {pace.money ? (
          <div className={s.viz}>
            <div className={s.vcap}>{`${productName(r.product)} GGR, per ${unit}`}</div>
            <LineChart
              tone="compare"
              label={`${productName(r.product)} GGR per ${unit}, ${words.cur.toLowerCase()} against ${words.prevName.toLowerCase()}. Left and right arrow keys read each ${unit}.`}
              categories={sparse(names.axis)}
              series={[{ name: words.prevName, values: then }, { name: words.cur, values: now }]}
              yTicks={yTicks([0, ...now, ...then], short)}
              initial={Math.max(0, now.length - 1)}
              nowIndex={running ? now.length - 1 : undefined}
              format={money}
              title={(i) => names.names[i] ?? ''}
            />
            <Legend a={words.cur} b={words.prevName} />
          </div>
        ) : null}
      </BlockCard>
    )
  }

  const total = rows.reduce((a, r) => a + (val(r.ggr) ?? 0), 0)
  // A share of GGR only reads right when no product lost money.
  const shares = total > 0 && rows.every((r) => (val(r.ggr) ?? 0) >= 0)
  const line = (r: (typeof rows)[number]) =>
    pace.money
      ? [shares ? `${Math.round(((val(r.ggr) ?? 0) / total) * 100)}% of GGR` : null, `Turnover ${money(val(r.turnover) ?? 0)}`, `Hold ${pct(hold(r.ggr, r.turnover))}`, `${count(r.players)} players`].filter(Boolean).join(' · ')
      : `${count(r.bets)} bets`
  return (
    <BlockCard title="Products" icon="products" link={link}>
      <div className={s.vcap}>{pace.money ? 'GGR by product' : 'Players by product'}</div>
      <BarList
        label={pace.money ? 'GGR by product' : 'Players by product'}
        rows={rows.map((r) => ({ key: r.product, label: productName(r.product), value: pace.money ? val(r.ggr) ?? 0 : r.players, sub: line(r) }))}
        format={pace.money ? money : count}
        onOpen={open}
      />
    </BlockCard>
  )
}
