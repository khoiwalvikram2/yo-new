import { useMemo } from 'react'
import { useTableExport } from '@/shared/hooks/useTableExport'
import type { TableExportColumn } from '@/shared/utils/tableExport'
import { shareRatesExportText, type Whitelabel } from '../whitelabelsListModel'

/** The Excel export of every whitelabel the search matched (not just the page on screen), for the toolbar's menu. */
export function useWhitelabelsExport(rows: Whitelabel[]) {
  const columns: TableExportColumn<Whitelabel>[] = useMemo(
    () => [
      { header: 'Name', key: 'name', width: 22, getter: (w) => w.name ?? '' },
      { header: 'ID', key: 'id', width: 28, getter: (w) => w.id ?? '' },
      { header: 'Primary Domain', key: 'domain', width: 14, getter: (w) => w.domain ?? '' },
      { header: 'Share %', key: 'shareRates', width: 24, getter: shareRatesExportText },
      { header: 'Credit Limit', key: 'creditLimit', width: 14, getter: (w) => (w.creditLimit != null ? Number(w.creditLimit) : null) },
      { header: 'Credit Available', key: 'creditAvailable', width: 16, getter: (w) => (w.creditAvailable != null ? Number(w.creditAvailable) : null) },
      { header: 'Credit Used', key: 'creditUsed', width: 14, getter: (w) => (w.creditUsed != null ? Number(w.creditUsed) : null) },
      { header: 'Status', key: 'status', width: 12, getter: (w) => w.status ?? '' },
    ],
    [],
  )

  return useTableExport({
    data: rows,
    columns,
    filename: 'Whitelabels',
    sheetName: 'Whitelabels',
    title: `Whitelabels — ${rows.length} whitelabel(s)`,
  })
}
