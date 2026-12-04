import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { IconArrowUp, IconArrowsExchange, IconChartBar, IconCircleArrowUp, IconClock, IconUsers, IconWallet } from '@tabler/icons-react'
import clsx from 'clsx'
import { CapsuleBars } from '@/ui/charts/CapsuleBars'
import { CapsuleProgress } from '@/ui/charts/CapsuleProgress'
import { CountUp } from '@/ui/charts/CountUp'
import { DotChart } from '@/ui/charts/DotChart'
import { LineChart, type LineSeries } from '@/ui/charts/LineChart'
import { StripeBar } from '@/ui/charts/StripeBar'
import { strokeFor } from '@/ui/components/icons'
import { Money } from '@/ui/components/Money'
import { StatusPill } from '@/ui/components/StatusPill'
import { KitSection, type KitSectionMeta } from '../KitSection'
import own from './ChartsSection.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'charts', title: 'Chart parts', order: 95 }

/* Sample data, from the mockup's Dashboard. */
const inr = (n: number) => Math.round(n).toLocaleString('en-IN')
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`

const HOURS = [3.1, 2.2, 1.4, 1, 0.8, 0.9, 1.6, 2.4, 3.2, 3.9, 4.4, 4.1, 4.6, 5.2, 5.6, 5.1, 5.9, 6.8, 8.2, 8.9, 9.4, 8.6, 6.1, 4.2]
const NOW = 21
const RUPEES_PER_STEP = 4064
const REVENUE = 486000
/** Money that comes in while the page is open, one every few seconds, as on the mockup's Dashboard. */
const ARRIVALS = [5400, 12100, 4200, 9800, 6300]

const ONLINE = [5100, 4600, 4900, 5800, 6200, 6900, 7400, 8100, 9400, 9870, 8900, 8412]
const onlineLabel = (i: number) => (i === ONLINE.length - 1 ? 'Now' : hourLabel(NOW - (ONLINE.length - 1 - i)))

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const PER_MONTH = 4
/** Four points a month so the lines move like real money; each passes through its month's figure. */
const wiggle = (a: readonly number[], seed: number) =>
  Array.from({ length: (a.length - 1) * PER_MONTH + 1 }, (_, i) => {
    const m = Math.floor(i / PER_MONTH)
    const t = (i % PER_MONTH) / PER_MONTH
    const base = m >= a.length - 1 ? a[a.length - 1] : a[m] + (a[m + 1] - a[m]) * t
    return base + Math.sin(Math.PI * t) * (Math.sin(i * 1.7 + seed) * 6 + Math.sin(i * 0.63 + seed * 2) * 4)
  })
const DEPOSITS = [82, 88, 79, 95, 101, 97, 108, 104, 112, 109, 118, 124]
const WITHDRAWALS = [61, 66, 60, 71, 74, 70, 79, 77, 83, 80, 86, 92]
const FLOW: readonly [LineSeries, LineSeries] = [
  { name: 'Deposits', values: DEPOSITS, points: wiggle(DEPOSITS, 1) },
  { name: 'Withdrawals', values: WITHDRAWALS, points: wiggle(WITHDRAWALS, 4) },
]
const TICKS = [{ value: 60, label: '60L' }, { value: 80, label: '80L' }, { value: 100, label: '1Cr' }, { value: 120, label: '1.2Cr' }]
const lakhs = (v: number) => (v >= 100 ? `₹${(v / 100).toFixed(2)}Cr` : `₹${v}L`)

const METHODS = [
  { name: 'UPI', value: 769400, players: 1203 },
  { name: 'IMPS', value: 260600, players: 409 },
  { name: 'NEFT', value: 148900, players: 233 },
  { name: 'Other', value: 62000, players: 101 },
]
const PAID = METHODS.reduce((sum, m) => sum + m.value, 0)
const PARTS = METHODS.map((m) => ({
  name: m.name,
  value: m.value,
  detail: `${m.name}: ₹${inr(m.value)} to ${inr(m.players)} players · ${Math.round((m.value / PAID) * 100)}% of the month`,
}))

const icon = (Icon: typeof IconUsers) => <Icon size={18} stroke={strokeFor(18)} aria-hidden="true" />
const rise = (i: number) => ({ '--i': i }) as CSSProperties

function Head({ tile, title, mint, children }: { tile: ReactNode; title: ReactNode; mint?: boolean; children?: ReactNode }) {
  return (
    <header className={own.head}>
      <span className={clsx(own.tile, mint && own.mint)}>{tile}</span>
      <h3 className={own.title}>{title}</h3>
      {children}
    </header>
  )
}

const Delta = ({ children }: { children: ReactNode }) => (
  <span className={own.delta}>
    <IconArrowUp size={12} stroke={strokeFor(12)} aria-hidden="true" />
    {children}
  </span>
)

function useArrivals() {
  const [state, setState] = useState({ added: 0, last: 0 })
  useEffect(() => {
    let k = 0
    const id = window.setInterval(() => {
      const amount = ARRIVALS[k++ % ARRIVALS.length]
      setState((s) => ({ added: s.added + amount, last: amount }))
    }, 4200)
    return () => window.clearInterval(id)
  }, [])
  return state
}

export default function ChartsSection() {
  const { added, last } = useArrivals()
  const hours = HOURS.map((v, i) => (i === NOW ? v + added / RUPEES_PER_STEP : v))
  const hourTip = (i: number, hovered: boolean) => {
    const money = `+₹${inr(Math.round((hours[i] * RUPEES_PER_STEP) / 100) * 100)}`
    return hovered ? `${money} · ${hourLabel(i)}` : money
  }

  return (
    <KitSection id={meta.id} title={meta.title} note="Small charts that carry the number only. Pointer, touch or the arrow keys read each point.">
      <div className={own.stage}>
        <div className={own.top}>
          <section className={clsx(own.card, own.hero)} style={rise(0)} aria-label="Net revenue">
            <Head tile={icon(IconChartBar)} mint title={<>Net revenue<span className={own.live} role="img" aria-label="Live" /></>}>
              <div className={own.heroNum}>
                <b className={own.big}>
                  <CountUp value={REVENUE + added} format={(v) => <Money value={v} short />} bump={last ? `+₹${inr(last)}` : undefined} />
                </b>
                <span className={own.cap}>
                  <Delta>12.4%</Delta> vs yesterday
                </span>
              </div>
            </Head>
            <DotChart label="Net revenue today, by hour. Left and right arrow keys read each hour." values={hours} current={NOW} highlightFrom={18} futureFaint tip={hourTip} />
          </section>
          <section className={own.card} style={rise(1)} aria-label="Payout queue">
            <Head tile={icon(IconCircleArrowUp)} title="Payout queue">
              <StatusPill tone="warn" icon={<IconClock size={14} stroke={strokeFor(14)} />}>Oldest 44 min</StatusPill>
            </Head>
            <div className={own.figures}>
              <b className={own.big}>
                <CountUp value={324800} format={(v) => <Money value={v} />} />
              </b>
              <span className={own.side}>
                <b>42%</b> cleared
              </span>
            </div>
            <CapsuleProgress label="Requests cleared today" value={118} total={281} />
          </section>
          <section className={own.card} style={rise(2)} aria-label="Players online">
            <Head tile={icon(IconUsers)} title="Players online" />
            <div className={own.figures}>
              <b className={own.big}>
                <CountUp value={8412} format={inr} />
              </b>
              <Delta>6.3%</Delta>
            </div>
            <CapsuleBars label="Players online over the last 12 hours. Left and right arrow keys read each hour." values={ONLINE} tip={(i) => `${inr(ONLINE[i])} · ${onlineLabel(i)}`} />
          </section>
        </div>
        <div className={own.bottom}>
          <section className={own.card} style={rise(3)} aria-label="Deposits and withdrawals">
            <Head tile={icon(IconArrowsExchange)} title="Deposits and withdrawals">
              <Delta>9.1% net</Delta>
            </Head>
            <LineChart
              label="Deposits and withdrawals by month in 2026. Left and right arrow keys read each month."
              categories={MONTHS.map((m) => m.slice(0, 3))}
              series={FLOW}
              yTicks={TICKS}
              initial={10}
              format={lakhs}
              title={(i) => `${MONTHS[i]} 2026`}
            />
          </section>
          <section className={own.card} style={rise(4)} aria-label="Paid out by method">
            <Head tile={icon(IconWallet)} title="Paid out by method">
              <span className={own.cap}>This month · ₹12.41L</span>
            </Head>
            <StripeBar label="Paid out by method this month" parts={PARTS} />
          </section>
        </div>
      </div>
    </KitSection>
  )
}
