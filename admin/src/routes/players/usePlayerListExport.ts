import { useState } from 'react'
import { useApolloClient } from '@apollo/client'
import { notify } from '@/shared/services/notification'
import { exportPlayerListToExcel } from './utils/exportPlayerList'
import { PlayerStatsByIdsQuery, UsersPageQuery } from './playersSearchQueries'
import type { SearchPlayer, SearchPlayerStats, StatsRow } from './playersSearchModel'

/** Rows per request when Export Excel loads the whole list (usersPage serves at most 100). */
const EXPORT_PAGE_SIZE = 100

/** Export Excel writes the whole list under the current filters, not the page on screen (it used to write the
 *  10 rows shown under a title claiming every player): every page of usersPage, then the rows' stats. */
export function usePlayerListExport(variables: Record<string, unknown>, shownRows: number) {
  const client = useApolloClient()
  const [exporting, setExporting] = useState(false)
  async function loadAll(): Promise<SearchPlayer[]> {
    const rows: SearchPlayer[] = []
    let total = Number.POSITIVE_INFINITY
    while (rows.length < total) {
      const { data } = await client.query({ query: UsersPageQuery, variables: { ...variables, offset: rows.length, limit: EXPORT_PAGE_SIZE }, fetchPolicy: 'network-only' })
      const batch: SearchPlayer[] = data?.usersPage?.items ?? []
      total = Number(data?.usersPage?.total ?? 0)
      if (batch.length === 0) break
      rows.push(...batch)
    }
    const stats = new Map<string, SearchPlayerStats | undefined>()
    for (let i = 0; i < rows.length; i += EXPORT_PAGE_SIZE) {
      const ids = rows.slice(i, i + EXPORT_PAGE_SIZE).map(row => row.id)
      const { data } = await client.query({ query: PlayerStatsByIdsQuery, variables: { ids }, fetchPolicy: 'network-only' })
      for (const row of (data?.playersStatsByIds ?? []) as StatsRow[]) if (row?.playerId) stats.set(String(row.playerId), row.stats ?? undefined)
    }
    return rows.map(row => ({ ...row, stats: stats.get(String(row.id)) }))
  }
  async function run() {
    if (!shownRows) { notify.warning('There are no players to export.', 'No data'); return }
    setExporting(true)
    // The file's title counts the rows it holds: it used to claim the whole list over the current page's rows.
    try { const rows = await loadAll(); await exportPlayerListToExcel(rows, rows.length); notify.success('Player list exported to Excel successfully.', 'Export complete') }
    catch (cause) { notify.error(cause instanceof Error ? cause.message : 'Something went wrong during export.', 'Export failed') }
    finally { setExporting(false) }
  }
  return { exporting, run }
}
