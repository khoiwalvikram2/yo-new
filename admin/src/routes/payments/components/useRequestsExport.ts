import { useState } from 'react'
import { useApolloClient, type DocumentNode } from '@apollo/client'
import { ADMIN_DEPOSIT_REQUESTS } from '@/lib/graphql/deposits'
import { ADMIN_WITHDRAWAL_REQUESTS } from '@/lib/graphql/withdrawals'
import { toast } from '@/ui/components/toast'
import type { DepositRequest } from '../depositRequestsModel'
import type { WithdrawalRequest, WithdrawalRequestsFilter } from '../withdrawalRequestsModel'
import { exportDepositsToExcel } from '../utils/exportDeposits'
import { exportWithdrawalsToExcel } from '../utils/exportWithdrawals'

/** Filter fields for adminDepositRequests (excluding offset/limit). */
export type DepositRequestsExportFilter = {
  status?: string
  method?: string
  source?: 'GATEWAY'
  query?: string
  fromDate?: string
  toDate?: string
  includeGatewayOrders?: boolean
}

/** Export Excel for a queue's "…" menu: every row the list's filters match (paged), not only the page in view. */
export interface RequestsExport {
  exporting: boolean
  /** Nothing to export, or the list is loading. */
  disabled: boolean
  run: () => Promise<void>
}

interface ExportSource<Row> {
  query: DocumentNode
  /** The list field of the answer. */
  field: string
  /** "withdrawal request" */
  noun: string
  write: (rows: Row[], count: number) => Promise<void>
}

const EXPORT_CHUNK = 500

function useRequestsExport<Row>(source: ExportSource<Row>, total: number, filter: object, fetching: boolean): RequestsExport {
  const client = useApolloClient()
  const [exporting, setExporting] = useState(false)

  const run = async () => {
    if (total <= 0) {
      toast({ title: 'No Data', message: `There are no ${source.noun}s to export for the current filters.`, tone: 'warn' })
      return
    }
    setExporting(true)
    try {
      const allRows: Row[] = []
      let offset = 0
      let serverTotal = total
      while (true) {
        const { data, error } = await client.query<Record<string, { items: Row[]; total: number }>>({
          query: source.query,
          variables: { input: { ...filter, offset, limit: EXPORT_CHUNK } },
          fetchPolicy: 'network-only',
        })
        if (error) throw error
        const batch = data?.[source.field]?.items ?? []
        serverTotal = data?.[source.field]?.total ?? serverTotal
        if (!batch.length) break
        allRows.push(...batch)
        if (allRows.length >= serverTotal || batch.length < EXPORT_CHUNK) break
        offset += batch.length
      }

      if (!allRows.length) {
        toast({ title: 'No Data', message: `There are no ${source.noun}s to export.`, tone: 'warn' })
        return
      }

      await source.write(allRows, allRows.length)
      toast({
        title: 'Export Complete',
        message: `${allRows.length.toLocaleString()} ${source.noun}${allRows.length === 1 ? '' : 's'} exported to Excel.`,
        tone: 'ok',
      })
    } catch (err: unknown) {
      const messageText = err instanceof Error ? err.message : 'Something went wrong during export.'
      toast({ title: 'Export Failed', message: messageText, tone: 'error' })
    } finally {
      setExporting(false)
    }
  }

  return { exporting, disabled: total <= 0 || fetching || exporting, run }
}

const WITHDRAWALS: ExportSource<WithdrawalRequest> = {
  query: ADMIN_WITHDRAWAL_REQUESTS,
  field: 'adminWithdrawalRequests',
  noun: 'withdrawal request',
  write: exportWithdrawalsToExcel,
}

const DEPOSITS: ExportSource<DepositRequest> = {
  query: ADMIN_DEPOSIT_REQUESTS,
  field: 'adminDepositRequests',
  noun: 'deposit request',
  write: exportDepositsToExcel,
}

export function useWithdrawalRequestsExport(total: number, filter: WithdrawalRequestsFilter, fetching: boolean): RequestsExport {
  return useRequestsExport(WITHDRAWALS, total, filter, fetching)
}

export function useDepositRequestsExport(total: number, filter: DepositRequestsExportFilter, fetching: boolean): RequestsExport {
  return useRequestsExport(DEPOSITS, total, filter, fetching)
}
