import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { IconArrowDown, IconArrowUp, IconArrowsExchange, IconChartBar, IconChevronRight, IconCircleArrowUp, IconUsers, IconWallet } from '@tabler/icons-react'
import clsx from 'clsx'
import { CapsuleBars } from '@/ui/charts/CapsuleBars'
import { CountUp } from '@/ui/charts/CountUp'
import { DotChart } from '@/ui/charts/DotChart'
import { LineChart } from '@/ui/charts/LineChart'
import { StripeBar } from '@/ui/charts/StripeBar'
import { Money, formatMoney } from '@/ui/components/Money'
import { Skeleton } from '@/ui/components/Skeleton'
import { strokeFor } from '@/ui/components/icons'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useDashboardStore } from '@/state/dashboardStore'
import { ROUTES } from '@/shared/core/constants'
import { comparisonHint, comparisonText, periodName, signedMoney, trimZeros, yTicks, type Change } from './homeModel'
import { useHomeData, type Load } from './useHomeData'
import { LeftOutNotice, UnreadNotice } from './LeftOutNotice'
import styles from './DashboardHome.module.css'

const FAILED = 'Could not load these figures.'

const icon = (Glyph: typeof IconUsers) => <Glyph size={18} stroke={strokeFor(18)} aria-hidden="true" />
const rise = (i: number) => ({ '--i': i }) as CSSProperties
const count = (n: number) => Math.round(n).toLocaleString('en-IN')
/** A card is busy while any query it draws from has not answered yet. */
const busy = (...loads: (Load | 'empty')[]) => loads.includes('loading') || undefined

function Head({ tile, title, mint, children }: { tile: ReactNode; title: ReactNode; mint?: boolean; children?: ReactNode }) {
  return (
    <header className={styles.cardHead}>
      <span className={clsx(styles.tile, mint && styles.mint)}>{tile}</span>
      <h3 className={styles.cardTitle}>{title}</h3>
      {children}
    </header>
  )
}

/** A change pill: mint-green up, red down; "New" when the earlier figure was next to nothing. */
function Delta({ change, children }: { change: Change; children?: ReactNode }) {
  const Arrow = change.down ? IconArrowDown : IconArrowUp
  return (
    <span className={clsx(styles.delta, change.down && styles.down)}>
      <Arrow size={12} stroke={strokeFor(12)} aria-hidden="true" />
      {change.percent === null ? 'New' : `${Math.abs(change.percent).toFixed(1)}%`}
      {children}
    </span>
  )
}

/** A card's main number: the figure once its query has it, a placeholder while it loads, a dash when there is none. */
function Figure({ load, value, dark, children }: { load: Load; value: number | undefined; dark?: boolean; children: (v: number) => ReactNode }) {
  if (value !== undefined) return <>{children(value)}</>
  if (load === 'loading') return <Skeleton className={clsx(styles.figureSkeleton, dark && styles.darkSkeleton)} width={dark ? 132 : 150} height={30} radius="pill" />
  return <span title="Not available">{'—'}</span>
}

const HOLD = { dots: styles.hold, bars: styles.holdBars, line: styles.holdLine }

/** Where a daily chart goes: the chart once its days are in, its height held while they load, else a line saying why. */
function Daily({ load, empty, chart, children }: { load: Load | 'empty'; empty: string; chart: keyof typeof HOLD; children: ReactNode }) {
  if (load === 'ready') return <>{children}</>
  if (load === 'loading') return <div className={HOLD[chart]} />
  return <p className={clsx(styles.instead, HOLD[chart])}>{load === 'empty' ? empty : 'Could not load the daily figures.'}</p>
}

/** The Overview dashboard: three small cards and two wide ones on the page's own queries. `platformWide` is the
 *  super admin's "All whitelabels", whose daily figures add up every whitelabel's. */
export function DashboardHome({ platformWide = false }: { platformWide?: boolean }) {
  const d = useHomeData()
  const { getCurrencySymbol, selectedCurrency } = useCurrency()
  const range = useDashboardStore((s) => s.filters.dateRange)
  const symbol = getCurrencySymbol?.() || '₹'
  const units = (selectedCurrency ?? 'INR') === 'INR' ? 'indian' : 'western'
  const money = (v: number) => signedMoney(v, symbol, units)
  const compact = (v: number) => {
    const m = formatMoney(v, { units, short: true })
    return `${m.negative ? '−' : ''}${trimZeros(m.digits)}${m.unit}`
  }
  const noDaily = platformWide ? 'No daily figures for these days in any whitelabel.' : 'No daily figures for these days.'
  const comparison = d.previous ? comparisonText(range.preset, d.previous, d.running) : null
  const hint = comparisonHint(range.preset, d.running)

  // The server works out each day's net revenue from that day's gross at the window's average rates, so a day
  // is an estimate; it is said only for the day picked, so no dot stands beside the card's real figure.
  const revenue = d.revenueByDay
  const revenueTip = (i: number, picked: boolean) => (picked && revenue ? `≈ ${signedMoney(revenue[i], symbol, units, true)} est. · ${d.labels[i]}` : '')

  const online = d.activeByDay?.slice(-12)
  const onlineLabels = d.labels.slice(-12)

  const flow = d.depositsByDay && d.withdrawalsByDay ? { deposits: d.depositsByDay, withdrawals: d.withdrawalsByDay } : undefined
  const every = Math.ceil(d.labels.length / 10)
  const categories = d.labels.map((l, i) => (i === d.labels.length - 1 || (d.labels.length - 1 - i) % every === 0 ? l : ''))

  const methods = d.paidDirect !== undefined && d.paidManual !== undefined
    ? [{ name: 'Direct', value: d.paidDirect }, { name: 'Manual', value: d.paidManual }]
    : undefined
  const methodTotal = methods ? methods[0].value + methods[1].value : undefined
  const parts = methods?.map((m) => ({
    ...m,
    detail: `${m.name}: ${money(m.value)} · ${methodTotal ? Math.round((m.value / methodTotal) * 100) : 0}% of the period`,
  }))

  return (
    <div className={styles.page}>
      <LeftOutNotice names={d.leftOut} />
      <UnreadNotice parts={d.unread} />
      <div className={styles.top}>
        <section className={clsx(styles.card, styles.hero)} style={rise(0)} aria-label="Net revenue" aria-busy={busy(d.kpis, d.trends)}>
          <Head tile={icon(IconChartBar)} mint title={<>Net revenue{d.live ? <span className={styles.live} aria-hidden="true" /> : null}</>}>
            {d.live ? <span className={styles.vh}>Live: updates every minute.</span> : null}
            <div className={styles.heroNum}>
              <b className={styles.big}>
                <Figure load={d.kpis} value={d.netRevenue} dark>
                  {(v) => <CountUp value={v} format={(x) => <Money value={x} symbol={symbol} units={units} short />} />}
                </Figure>
              </b>
              {d.netRevenueChange ? (
                <span className={styles.cap} title={hint}>
                  <Delta change={d.netRevenueChange} /> {comparison}
                </span>
              ) : d.kpis === 'failed' ? (
                <span className={styles.cap}>{FAILED}</span>
              ) : null}
            </div>
          </Head>
          <Daily load={d.trends} empty={noDaily} chart="dots">
            {revenue ? (
              <DotChart label="Net revenue by day, estimated. Left and right arrow keys read each day." values={revenue} current={revenue.length - 1} highlightFrom={Math.max(0, revenue.length - 3)} tip={revenueTip} />
            ) : null}
          </Daily>
        </section>

        <section className={styles.card} style={rise(1)} aria-label="Payout queue" aria-busy={busy(d.ops)}>
          <Head
            tile={icon(IconCircleArrowUp)}
            title={
              <Link className={styles.link} to={ROUTES.PAYMENTS_WITHDRAWALS}>
                Payout queue
                <IconChevronRight size={16} stroke={strokeFor(16)} aria-hidden="true" />
              </Link>
            }
          />
          <div className={styles.figures}>
            <b className={styles.big}>
              <Figure load={d.ops} value={d.waiting}>
                {(v) => <CountUp value={v} format={(x) => <Money value={x} symbol={symbol} units={units} />} />}
              </Figure>
            </b>
            {d.waitingRequests !== undefined ? (
              <span className={styles.side}>
                <b>{count(d.waitingRequests)}</b> {d.waitingRequests === 1 ? 'request' : 'requests'}
              </span>
            ) : null}
          </div>
          {/* The queue is what waits now, whatever its age; the period above does not move it. */}
          {d.ops === 'failed' ? <p className={styles.note}>{FAILED}</p> : null}
        </section>

        <section className={styles.card} style={rise(2)} aria-label="Players online" aria-busy={busy(d.ops, d.trends)}>
          <Head tile={icon(IconUsers)} title="Players online" />
          <div className={styles.figures}>
            <b className={styles.big}>
              <Figure load={d.ops} value={d.onlineNow}>
                {(v) => <CountUp value={v} format={count} />}
              </Figure>
            </b>
            {d.ops === 'failed' ? <span className={styles.side}>{FAILED}</span> : null}
          </div>
          <Daily load={d.trends} empty={noDaily} chart="bars">
            {online ? (
              <CapsuleBars label="Active players by day. Left and right arrow keys read each day." values={online} tip={(i) => `${count(online[i])} active · ${onlineLabels[i]}`} />
            ) : null}
          </Daily>
        </section>
      </div>

      <div className={styles.bottom}>
        <section className={styles.card} style={rise(3)} aria-label="Deposits and withdrawals" aria-busy={busy(d.trends)}>
          <Head tile={icon(IconArrowsExchange)} title="Deposits and withdrawals">
            {d.netFlowChange ? (
              <span title={hint ?? comparison ?? undefined}>
                <Delta change={d.netFlowChange}> net</Delta>
                {comparison ? <span className={styles.vh}>{comparison}</span> : null}
              </span>
            ) : null}
          </Head>
          <Daily load={d.trends} empty={noDaily} chart="line">
            {flow ? (
              <LineChart
                label="Deposits and withdrawals by day. Left and right arrow keys read each day."
                categories={categories}
                series={[
                  { name: 'Deposits', values: flow.deposits },
                  { name: 'Withdrawals', values: flow.withdrawals },
                ]}
                yTicks={yTicks([...flow.deposits, ...flow.withdrawals], compact)}
                initial={categories.length - 1}
                format={(v) => `${symbol}${compact(v)}`}
                title={(i) => d.labels[i]}
              />
            ) : null}
          </Daily>
        </section>

        <section className={styles.card} style={rise(4)} aria-label="Paid out by method" aria-busy={busy(d.ops)}>
          <Head tile={icon(IconWallet)} title="Paid out by method">
            <span className={styles.cap}>
              {periodName(range.preset, range)}
              {methodTotal === undefined ? null : ` · ${symbol}${compact(methodTotal)}`}
            </span>
          </Head>
          {d.ops === 'failed' ? (
            <p className={styles.note}>{FAILED}</p>
          ) : parts === undefined || methodTotal === undefined ? (
            <div className={styles.holdStripe} />
          ) : methodTotal > 0 ? (
            <StripeBar label="Paid out by method" parts={parts} />
          ) : (
            <p className={styles.empty}>Nothing paid out in this period.</p>
          )}
        </section>
      </div>
    </div>
  )
}
