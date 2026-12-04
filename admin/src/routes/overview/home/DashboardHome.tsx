import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { IconArrowDown, IconArrowUp, IconArrowsExchange, IconChartBar, IconChevronRight, IconCircleArrowUp, IconUsers, IconWallet } from '@tabler/icons-react'
import clsx from 'clsx'
import { CapsuleBars } from '@/ui/charts/CapsuleBars'
import { CapsuleProgress } from '@/ui/charts/CapsuleProgress'
import { CountUp } from '@/ui/charts/CountUp'
import { DotChart } from '@/ui/charts/DotChart'
import { LineChart } from '@/ui/charts/LineChart'
import { StripeBar } from '@/ui/charts/StripeBar'
import { Money, formatMoney } from '@/ui/components/Money'
import { strokeFor } from '@/ui/components/icons'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useDashboardStore, type DateRangePreset } from '@/state/dashboardStore'
import { ROUTES } from '@/shared/core/constants'
import { yTicks } from './homeModel'
import { useHomeData } from './useHomeData'
import styles from './DashboardHome.module.css'

const COMPARISON: Partial<Record<DateRangePreset, string>> = {
  today: 'vs yesterday',
  last7days: 'vs previous 7 days',
  last30days: 'vs previous 30 days',
}
const PERIOD_NAME: Partial<Record<DateRangePreset, string>> = { today: 'Today', last7days: 'Last 7 days', last30days: 'Last 30 days' }

const icon = (Glyph: typeof IconUsers) => <Glyph size={18} stroke={strokeFor(18)} aria-hidden="true" />
const rise = (i: number) => ({ '--i': i }) as CSSProperties
const count = (n: number) => Math.round(n).toLocaleString('en-IN')

function Head({ tile, title, mint, children }: { tile: ReactNode; title: ReactNode; mint?: boolean; children?: ReactNode }) {
  return (
    <header className={styles.cardHead}>
      <span className={clsx(styles.tile, mint && styles.mint)}>{tile}</span>
      <h3 className={styles.cardTitle}>{title}</h3>
      {children}
    </header>
  )
}

/** A change in percent: mint-green up, red down. Nothing at all when there is no earlier figure to compare with. */
function Delta({ percent, children }: { percent: number | undefined; children?: ReactNode }) {
  if (percent === undefined) return null
  const down = percent < 0
  const Arrow = down ? IconArrowDown : IconArrowUp
  return (
    <span className={clsx(styles.delta, down && styles.down)}>
      <Arrow size={12} stroke={strokeFor(12)} aria-hidden="true" />
      {Math.abs(percent).toFixed(1)}%{children}
    </span>
  )
}

export function DashboardHome() {
  const d = useHomeData()
  const { getCurrencySymbol, selectedCurrency } = useCurrency()
  const preset = useDashboardStore((s) => s.filters.dateRange.preset)
  const symbol = getCurrencySymbol?.() || '₹'
  const units = (selectedCurrency ?? 'INR') === 'INR' ? 'indian' : 'western'
  const money = (v: number) => `${v < 0 ? '−' : ''}${symbol}${formatMoney(v, { units }).digits}`
  const compact = (v: number) => {
    const m = formatMoney(v, { units, short: true })
    return `${m.negative ? '−' : ''}${m.digits.replace(/\.?0+$/, '')}${m.unit}`
  }

  const revenue = d.revenueByDay
  const revenueTip = (i: number, hovered: boolean) => {
    const v = revenue?.[i] ?? 0
    const text = `${v < 0 ? '−' : '+'}${symbol}${formatMoney(Math.abs(v), { units }).digits}`
    return hovered ? `${text} · ${d.labels[i]}` : text
  }

  const paid = d.paid ?? 0
  const waiting = d.waiting ?? 0
  const queueTotal = paid + waiting
  const cleared = queueTotal > 0 ? Math.round((paid / queueTotal) * 100) : undefined

  const online = d.activeByDay?.slice(-12)
  const onlineLabels = d.labels.slice(-12)

  const flow = d.depositsByDay && d.withdrawalsByDay ? { deposits: d.depositsByDay, withdrawals: d.withdrawalsByDay } : undefined
  const every = Math.ceil(d.labels.length / 10)
  const categories = d.labels.map((l, i) => (i === d.labels.length - 1 || (d.labels.length - 1 - i) % every === 0 ? l : ''))

  const methods = [
    { name: 'Direct', value: d.paidDirect ?? 0 },
    { name: 'Manual', value: d.paidManual ?? 0 },
  ]
  const methodTotal = methods[0].value + methods[1].value
  const parts = methods.map((m) => ({
    ...m,
    detail: `${m.name}: ${money(m.value)} · ${methodTotal > 0 ? Math.round((m.value / methodTotal) * 100) : 0}% of the period`,
  }))

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <section className={clsx(styles.card, styles.hero)} style={rise(0)} aria-label="Net revenue">
          <Head tile={icon(IconChartBar)} mint title={<>Net revenue<span className={styles.live} role="img" aria-label="Live" /></>}>
            <div className={styles.heroNum}>
              <b className={styles.big}>
                <CountUp value={d.netRevenue ?? 0} format={(v) => <Money value={v} symbol={symbol} units={units} short />} />
              </b>
              <span className={styles.cap}>
                <Delta percent={d.netRevenueChange} /> {d.netRevenueChange === undefined ? null : COMPARISON[preset]}
              </span>
            </div>
          </Head>
          {revenue && revenue.length > 0 ? (
            <DotChart label="Net revenue by day. Left and right arrow keys read each day." values={revenue} current={revenue.length - 1} highlightFrom={Math.max(0, revenue.length - 3)} tip={revenueTip} />
          ) : (
            <div className={styles.hold} />
          )}
        </section>

        <section className={styles.card} style={rise(1)} aria-label="Payout queue">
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
              <CountUp value={waiting} format={(v) => <Money value={v} symbol={symbol} units={units} />} />
            </b>
            {d.waitingRequests !== undefined ? <span className={styles.vh}>{d.waitingRequests} requests</span> : null}
            {cleared !== undefined ? (
              <span className={styles.side}>
                <b>{cleared}%</b> cleared
              </span>
            ) : null}
          </div>
          <CapsuleProgress label="Share of payouts already paid" value={paid} total={queueTotal} format={money} />
        </section>

        <section className={styles.card} style={rise(2)} aria-label="Players online">
          <Head tile={icon(IconUsers)} title="Players online" />
          <div className={styles.figures}>
            <b className={styles.big}>
              <CountUp value={d.onlineNow ?? 0} format={count} />
            </b>
          </div>
          {online && online.length > 0 ? (
            <CapsuleBars label="Active players by day. Left and right arrow keys read each day." values={online} tip={(i) => `${count(online[i])} active · ${onlineLabels[i]}`} />
          ) : (
            <div className={styles.hold} />
          )}
        </section>
      </div>

      <div className={styles.bottom}>
        <section className={styles.card} style={rise(3)} aria-label="Deposits and withdrawals">
          <Head tile={icon(IconArrowsExchange)} title="Deposits and withdrawals">
            {d.netFlowChange === undefined ? null : <Delta percent={d.netFlowChange}> net</Delta>}
          </Head>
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
          ) : (
            <div className={styles.holdLine} />
          )}
        </section>

        <section className={styles.card} style={rise(4)} aria-label="Paid out by method">
          <Head tile={icon(IconWallet)} title="Paid out by method">
            <span className={styles.cap}>
              {PERIOD_NAME[preset] ?? 'This period'} · {symbol}
              {compact(methodTotal)}
            </span>
          </Head>
          {methodTotal > 0 ? <StripeBar label="Paid out by method" parts={parts} /> : <p className={styles.empty}>Nothing paid out in this period.</p>}
        </section>
      </div>
    </div>
  )
}

