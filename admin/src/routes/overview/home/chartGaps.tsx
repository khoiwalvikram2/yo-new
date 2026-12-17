import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react'

/** What one answer leaves out: the whitelabels ("All whitelabels" mode) and the parts it could not read. */
export interface Gaps {
  leftOut?: readonly string[] | null
  unread?: readonly string[] | null
}

type Report = (chart: string, gaps: Gaps | null) => void

/**
 * A tab's charts that read their own window (the KPI sparklines' 14 days, the Revenue bars' days, weeks or months,
 * the Financial summary) report what their answer leaves out here, so the tab's one line (OverviewPage, through
 * useTabLeftOut) names it beside what the period's figures leave out. OverviewPage provides it.
 */
export const ChartGapsContext = createContext<Report | null>(null)

/** The page side: what the mounted charts report, one entry per chart, and the function they report through. */
export function useChartGaps(): { gaps: Gaps[]; report: Report } {
  const [byChart, setByChart] = useState<ReadonlyMap<string, Gaps>>(() => new Map())
  const report = useCallback<Report>((chart, gaps) => {
    setByChart((current) => {
      if (!gaps && !current.has(chart)) return current
      const next = new Map(current)
      if (gaps) next.set(chart, gaps)
      else next.delete(chart)
      return next
    })
  }, [])
  const gaps = useMemo(() => [...byChart.values()], [byChart])
  return { gaps, report }
}

/** The chart side: while mounted, reports what its answer leaves out (nothing when it leaves nothing out). Outside
 *  a page that listens it does nothing. */
export function useReportChartGaps(answer: Gaps | null | undefined): void {
  const report = useContext(ChartGapsContext)
  const chart = useId()
  // The lists as one string, so a re-render with the same names does not report again.
  const key = JSON.stringify([answer?.leftOut ?? [], answer?.unread ?? []])
  useEffect(() => {
    const [leftOut, unread] = JSON.parse(key) as [string[], string[]]
    if (!report || (leftOut.length === 0 && unread.length === 0)) return undefined
    report(chart, { leftOut, unread })
    return () => report(chart, null)
  }, [report, chart, key])
}
