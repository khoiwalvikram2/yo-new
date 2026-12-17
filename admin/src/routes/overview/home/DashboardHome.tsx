import { useMemo, useState, type ReactNode } from 'react'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { useAuthStore } from '@/shared/core/authStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { useDashboardStore, type DateRangePreset } from '@/state/dashboardStore'
import { formatMoney } from '@/ui/components/Money'
import { isRunning, signedMoney, trimZeros } from './homeModel'
import { bucketFor, periodWords } from './paceModel'
import { overviewGates } from './overviewGates'
import { useOverviewData } from './useOverviewData'
import { OverviewContext, type DashboardTab, type OverviewCtx } from './overviewContext'
import { useIstNow } from './useIstNow'
import { LeftOutNotice } from './LeftOutNotice'
import { OpenDetailContext } from './detail/DetailContext'
import { DetailDrawer } from './detail/DetailDrawer'
import type { DetailKey } from './detail/detailKeys'
import { LiveStrip } from './blocks/LiveStrip'
import { RevenueHero } from './blocks/RevenueHero'
import { KpiStrip } from './blocks/KpiStrip'
import { CashFlowCard } from './blocks/CashFlowCard'
import { PlayersCard } from './blocks/PlayersCard'
import { RiskCard } from './blocks/RiskCard'
import { ProductsCard } from './blocks/ProductsCard'
import { BetsCard } from './blocks/BetsCard'
import { AgentsCard } from './blocks/AgentsCard'
import { WhitelabelsCard } from './blocks/WhitelabelsCard'
import styles from './overview.module.css'

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'last7days', label: '7 days' },
  { value: 'last30days', label: '30 days' },
] as const
const EMPTY: { domain: string; actions: string[] }[] = []
const SPAN: Record<number, string> = { 1: styles.c12, 2: styles.c6, 3: styles.c4 }

/** A row of one, two or three cards side by side (a card alone in its row goes wide: figures left, picture right). */
function Row({ cards }: { cards: { key: string; node: ReactNode }[] }) {
  if (cards.length === 0) return null
  return (
    <div className={styles.grid}>
      {cards.map((c) => <div key={c.key} className={SPAN[cards.length]}>{c.node}</div>)}
    </div>
  )
}

/**
 * The Overview (dashboard rethink, owner's mockup of 2026-12-16): a Live zone (activity now and the queues that need
 * the viewer) over a Performance zone for the period (revenue hero and KPI strip, the chart row, the list row, agents,
 * and the whitelabels in "All whitelabels" mode). Each block follows the viewer's permissions; a click on a figure
 * opens the details drawer. `platformWide` is the Super Admin's "All whitelabels".
 */
export function DashboardHome({ platformWide = false, onTab }: { platformWide?: boolean; onTab?: (tab: DashboardTab) => void }) {
  const perms = useAuthStore((st) => st.permissions) ?? EMPTY
  const modulesOff = useModulesOff()
  const gates = useMemo(() => overviewGates(perms, modulesOff, platformWide), [perms, modulesOff, platformWide])
  const range = useDashboardStore((st) => st.filters.dateRange)
  const setPreset = useDashboardStore((st) => st.setDateRangePreset)
  const dateRange = useMemo(() => ({ dateFrom: range.dateFrom, dateTo: range.dateTo }), [range.dateFrom, range.dateTo])
  const bucket = bucketFor(dateRange)
  const now = useIstNow()
  const running = isRunning(dateRange, now.valueOf())
  const words = periodWords(range.preset, running, now.format('HH:mm'))
  const data = useOverviewData(dateRange, bucket, gates)
  const [openKey, setOpenKey] = useState<DetailKey | null>(null)

  const { convertFromWhitelabelCurrency: conv, getCurrencySymbol, selectedCurrency } = useCurrency()
  const symbol = getCurrencySymbol?.() || '₹'
  const units = (selectedCurrency ?? 'INR') === 'INR' ? 'indian' : 'western'
  const ctx: OverviewCtx = {
    data,
    gates,
    preset: range.preset,
    dateRange,
    bucket,
    running,
    words,
    platformWide,
    money: (v) => signedMoney(conv(v), symbol, units),
    short: (v) => {
      const m = formatMoney(conv(v), { units, short: true })
      return `${m.negative ? '−' : ''}${symbol}${trimZeros(m.digits)}${m.unit}`
    },
    count: (v) => Math.round(v).toLocaleString('en-IN'),
    setPreset: (p: DateRangePreset) => setPreset(p),
    goTab: onTab,
  }

  const anyChip = Object.values(gates.chips).some(Boolean)
  const pick = (cards: [boolean, string, ReactNode][]) => cards.filter(([on]) => on).map(([, key, node]) => ({ key, node }))
  const chartsRow = pick([[gates.cash, 'cash', <CashFlowCard />], [gates.players, 'players', <PlayersCard />], [gates.risk, 'risk', <RiskCard />]])
  const listRow = pick([[gates.products, 'products', <ProductsCard />], [gates.bets, 'bets', <BetsCard />]])
  // A lone chart card and a lone list card share one row rather than each going wide.
  const rows = chartsRow.length === 1 && listRow.length === 1 ? [[...chartsRow, ...listRow]] : [chartsRow, listRow]

  return (
    <OverviewContext.Provider value={ctx}>
      <OpenDetailContext.Provider value={setOpenKey}>
        <div className={styles.page}>
          <LeftOutNotice names={data.leftOut} />
          {anyChip || gates.players || gates.risk ? <LiveStrip chips={anyChip} /> : null}
          <section className={styles.zone} aria-labelledby="ov-performance">
            <div className={styles.zhead}>
              <h2 id="ov-performance">Performance</h2>
              <span className={styles.meta}>{`${words.head} · ${words.vs}`}</span>
              <span className={styles.grow} />
              <SegmentedControl<string>
                label="Period"
                value={range.preset}
                options={PERIODS}
                onChange={(value) => setPreset(value as DateRangePreset)}
                stretch="phone"
                className={styles.period}
              />
            </div>
            <div className={styles.rows}>
              {gates.revenue ? (
                <div className={styles.grid}>
                  <div className={styles.c8}><RevenueHero /></div>
                  <div className={styles.c4}><KpiStrip /></div>
                </div>
              ) : null}
              {rows.map((cards, i) => <Row key={i} cards={cards} />)}
              {gates.agents ? <Row cards={[{ key: 'agents', node: <AgentsCard /> }]} /> : null}
              {gates.whitelabels ? <Row cards={[{ key: 'wls', node: <WhitelabelsCard /> }]} /> : null}
            </div>
          </section>
        </div>
        <DetailDrawer openKey={openKey} onClose={() => setOpenKey(null)} data={data} gates={gates} dateRange={dateRange} bucket={bucket} preset={range.preset} />
      </OpenDetailContext.Provider>
    </OverviewContext.Provider>
  )
}
