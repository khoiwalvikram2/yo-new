/* The details drawer's arithmetic and readers: the context every content gets, the comparison point, quiet today,
   money words, times, method names and the drill-down reader. Every figure comes from the API. */
import { useQuery } from '@apollo/client'
import dayjs from 'dayjs'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { DEFAULT_ADMIN_TZ } from '@/shared/utils/date'
import { useNeedsWhitelabelSelection } from '@/modules/matka/whitelabelScope'
import type { DateRangePreset } from '@/state/dashboardStore'
import { formatMoney } from '@/ui/components/Money'
import { DASHBOARD_DRILLDOWN_QUERY } from '../../graphql'
import { signedMoney, trimZeros } from '../homeModel'
import type { OverviewData } from '../useOverviewData'
import type { OverviewGates } from '../overviewGates'
import { val, type Bucket, type PacePoint } from '../paceModel'
import type { DetailKey } from './detailKeys'

/** What every drawer's content reads: the page's answers, the viewer's gates, the period and its words. */
export interface DetailCtx {
  data: OverviewData
  gates: OverviewGates
  dateRange: { dateFrom: string; dateTo: string }
  bucket: Bucket
  preset: DateRangePreset
  /** The period's words: "Today", "Yesterday by 18:34", "vs yesterday by 18:34". */
  words: { cur: string; prev: string; vs: string; prevName: string }
  /** The viewer may see money (the API's money gate). */
  money: boolean
  /** "All whitelabels": players of every whitelabel, whose profiles cannot be opened from here. */
  crossSite: boolean
  /** Opens the next drawer on the back stack. */
  open: (key: DetailKey) => void
}

/** The comparison point: Today up to the same time, any other period the whole previous window. */
export const previousPoint = (ctx: DetailCtx): PacePoint | undefined => {
  const pace = ctx.data.pace.data
  return ctx.preset === 'today' ? pace?.previousSameTime : pace?.previous.totals
}

/** Today with nothing in these figures yet: the drawer shows grey zero and yesterday's figure by now. */
export const quietToday = (ctx: DetailCtx, figures: readonly (number | null | undefined)[]) =>
  ctx.preset === 'today' && !!ctx.data.pace.data && figures.every((v) => !val(v))

/** Money as the page writes it, in the display currency; a whitelabel's own currency in "All whitelabels" lists. */
export function useMoneyWords() {
  const { convertFromWhitelabelCurrency, getCurrencySymbol, selectedCurrency, formatAmount } = useCurrency()
  const crossSite = useNeedsWhitelabelSelection()
  const symbol = getCurrencySymbol?.() || '₹'
  const units = (selectedCurrency ?? 'INR') === 'INR' ? 'indian' : 'western'
  const conv = (v: number) => (convertFromWhitelabelCurrency ? convertFromWhitelabelCurrency(v) : v)
  const money = (v: number, plus = false) => signedMoney(conv(v), symbol, units, plus)
  const compact = (v: number) => {
    const m = formatMoney(conv(v), { units, short: true })
    return `${m.negative ? '−' : ''}${symbol}${trimZeros(m.digits)}${m.unit}`
  }
  /** A drill-down cell: converted for one whitelabel; in "All whitelabels" in the row's own currency, else bare. */
  const drill = (value: string | null | undefined, currency: string | null | undefined) => {
    const n = Number(value)
    if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return null
    if (!crossSite) return money(n)
    const sign = n < 0 ? '−' : ''
    if (currency && formatAmount) return `${sign}${formatAmount(Math.abs(n), currency)}`
    return `${sign}${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
  }
  return { money, compact, drill, crossSite }
}

export const pct = (v: number) => `${trimZeros(v.toFixed(1))}%`
export const timeOf = (iso: string | null | undefined) => (iso ? dayjs(iso).tz(DEFAULT_ADMIN_TZ).format('HH:mm') : '')
export const minutesSince = (iso: string | null | undefined, now = Date.now()) => {
  const at = iso ? Date.parse(iso) : NaN
  return Number.isFinite(at) ? Math.max(0, (now - at) / 60_000) : null
}
/** A method in sentence case: "BANK_TRANSFER" → "Bank transfer", "BANK · HDFC · ••4821" → "Bank · HDFC · ••4821". */
export const sentence = (s: string) => {
  const [head, ...rest] = s.split(' · ')
  const t = head.replace(/_/g, ' ').trim().toLowerCase()
  return [/^(upi|imps|neft|rtgs)$/.test(t) ? t.toUpperCase() : t.charAt(0).toUpperCase() + t.slice(1), ...rest].join(' · ')
}


/** The section title over a slot chart. */
export const perSlot = (ctx: DetailCtx) => (ctx.bucket === 'HOUR' ? 'Hour by hour' : 'Day by day')

export const runningTotal = (values: readonly number[]) => {
  let t = 0
  return values.map((v) => (t += v))
}

export interface DrillRow {
  id: string
  cells: (string | null)[]
  playerId: number | null
  agentId: string | null
  currency?: string | null
}

interface Drill {
  title: string
  columns: { key: string; label: string; kind: string }[]
  rows: DrillRow[]
  total: number
  page: string | null
}

/** One page of a dashboard drill-down, read by column key. */
export function useDrill(ctx: DetailCtx, kind: string, arg: string | null, limit: number, skip = false) {
  const q = useQuery(DASHBOARD_DRILLDOWN_QUERY, {
    variables: { kind, arg, dateRange: ctx.dateRange, search: null, limit, offset: 0 },
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'all',
    skip,
  })
  const d: Drill | undefined = q.data?.dashboardDrilldown
  const at = new Map((d?.columns ?? []).map((c, i) => [c.key, i]))
  const cell = (row: DrillRow, key: string): string | null => {
    const i = at.get(key)
    return i === undefined ? null : row.cells[i] ?? null
  }
  return { d, cell, loading: q.loading && !d, error: d ? undefined : q.error }
}
