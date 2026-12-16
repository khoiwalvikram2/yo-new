import { createContext, useContext } from 'react'
import type { DateRangePreset } from '@/state/dashboardStore'
import type { OverviewGates } from './overviewGates'
import type { Bucket, PeriodWords } from './paceModel'
import type { OverviewData } from './useOverviewData'

export type DashboardTab = 'players' | 'financial' | 'agents'

/** What every block and drawer of the Overview reads: the answers, the viewer's gates, the period's words and the
 *  page's formats (money converted into the display currency). */
export interface OverviewCtx {
  data: OverviewData
  gates: OverviewGates
  preset: DateRangePreset
  dateRange: { dateFrom: string; dateTo: string }
  bucket: Bucket
  /** The period runs on past now (Today, or a range ending today). */
  running: boolean
  words: PeriodWords
  platformWide: boolean
  /** "₹1,23,456", "−₹500". */
  money: (v: number) => string
  /** "₹1.2L", for axes. */
  short: (v: number) => string
  count: (v: number) => string
  setPreset: (preset: DateRangePreset) => void
  goTab?: (tab: DashboardTab) => void
}

export const OverviewContext = createContext<OverviewCtx | null>(null)

export function useOverview(): OverviewCtx {
  const ctx = useContext(OverviewContext)
  if (!ctx) throw new Error('useOverview: outside the Overview')
  return ctx
}
