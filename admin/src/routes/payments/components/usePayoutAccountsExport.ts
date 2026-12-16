import { useState } from 'react'
import { toast } from '@/ui/components/toast'
import { exportFailureMessage, type PayoutAccountItem } from '../payoutAccountApprovalsModel'
import { exportPayoutAccountsToExcel } from '../utils/exportPayoutAccounts'

/** Export Excel for the toolbar's "…" menu: the rows on screen (the current page), titled with the server total. */
export function usePayoutAccountsExport(items: PayoutAccountItem[], total: number) {
  const [exporting, setExporting] = useState(false)
  const exportExcel = async () => {
    if (!items.length) {
      toast({ title: 'No Data', message: 'There are no payout accounts to export.', tone: 'warn' })
      return
    }
    setExporting(true)
    try {
      await exportPayoutAccountsToExcel(items, total)
      toast({ title: 'Export Complete', message: 'Payout accounts exported to Excel successfully.', tone: 'ok' })
    } catch (error: unknown) {
      toast({ title: 'Export Failed', message: exportFailureMessage(error), tone: 'error' })
    } finally {
      setExporting(false)
    }
  }
  return { exporting, exportExcel }
}
