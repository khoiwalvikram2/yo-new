/**
 * Money kinds for the dashboard's details drawer: deposits / withdrawals split by method, and the largest
 * requests. They reuse dashboardDrilldownService's direct-request builders (passed in, so this file has no
 * runtime import of the service) and so keep the same window, status and tenant rules.
 */
import { sql, type SQL } from 'drizzle-orm'
import type { DrillSpec, DrillContext } from './dashboardDrilldownService.js'

type Builder = (c: DrillContext) => SQL

const METHOD_COLUMNS: DrillSpec['columns'] = [
  { key: 'method', label: 'Method', kind: 'text' },
  { key: 'count', label: 'Count', kind: 'count' },
  { key: 'amount', label: 'Amount', kind: 'money' },
]

/** One row per method; a withdrawal's method is the first part of its account label ("BANK · HDFC · ..."). */
export function methodsSpec(base: DrillSpec, direct: Builder, noun: string): DrillSpec {
  return {
    title: `${noun} by method`,
    subtitle: (c) => base.subtitle({ ...c, arg: 'direct' }),
    columns: METHOD_COLUMNS,
    source: (c) => sql`
      SELECT COALESCE(NULLIF(SPLIT_PART(d.method, ' · ', 1), ''), 'Unknown') AS row_id,
        COALESCE(NULLIF(SPLIT_PART(d.method, ' · ', 1), ''), 'Unknown') AS method,
        COALESCE(NULLIF(SPLIT_PART(d.method, ' · ', 1), ''), 'Unknown') AS search_text,
        COUNT(*)::int AS count, SUM(d.amount) AS amount
      FROM (${direct(c)}) d GROUP BY 1`,
    order: sql`q.amount DESC`,
    page: base.page,
  }
}

/** arg 'largest': direct requests only, biggest first. */
export function withLargest(base: DrillSpec, direct: Builder): DrillSpec {
  return {
    ...base,
    subtitle: (c) => (c.arg === 'largest' ? `${base.subtitle({ ...c, arg: 'direct' })} · largest first` : base.subtitle(c)),
    source: (c) => (c.arg === 'largest' ? direct(c) : base.source(c)),
    order: (c) => (c.arg === 'largest' ? sql`q.amount DESC` : typeof base.order === 'function' ? base.order(c) : base.order),
  }
}
