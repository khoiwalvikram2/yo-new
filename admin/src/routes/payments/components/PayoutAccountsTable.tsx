import { useMemo, useState, type ReactNode } from 'react'
import { IconEye, IconInbox } from '@tabler/icons-react'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { Card } from '@/ui/components/Card'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { strokeFor } from '@/ui/components/icons'
import { StatusPill } from '@/ui/components/StatusPill'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { toast } from '@/ui/components/toast'
import { statusTab } from '../queueModel'
import {
  exportFailureMessage,
  payoutAccountLine,
  payoutStatusLabel,
  type PayoutAccountItem,
} from '../payoutAccountApprovalsModel'
import { exportPayoutAccountsToExcel } from '../utils/exportPayoutAccounts'
import { PlayerCell } from './queueCells'
import { PAYOUT_STATUS_TABS_ID } from './PayoutAccountsFiltersBar'
import styles from './RequestQueue.module.css'

// The export utility and the page read the row type from here, as they always have.
export type { PayoutAccountItem } from '../payoutAccountApprovalsModel'

type PayoutAccountsTableProps = {
  items: PayoutAccountItem[]
  fetching: boolean
  /** The status tab in force ('' is All); the Status column shows only on All. */
  status: string
  onView: (item: PayoutAccountItem) => void
  /** The card's head: the status tabs, the search and the period field. */
  head?: ReactNode
  footer?: ReactNode
  /** The row whose details drawer is open. */
  openId?: string
}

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

/** One line per account: who, which account, its state and when; holder, number, IFSC and bank with their copy
 *  actions are in the drawer the row opens. The card carries no title: the toolbar names the page. */
export function PayoutAccountsTable({ items, fetching, status, onView, head, footer, openId }: PayoutAccountsTableProps) {
  const { formatDateTime } = useFormatDate()
  const columns = useMemo<DataTableColumn<PayoutAccountItem>[]>(
    () => [
      { key: 'user', header: 'Player', minWidth: 160, cell: (item) => <PlayerCell user={item.user} /> },
      {
        key: 'account',
        header: 'Account',
        cell: (item) => (
          <span className={styles.stack}>
            <span className={styles.methodText} title={item.accountNumber}>{payoutAccountLine(item)}</span>
            {item.accountHolderName ? <span className={styles.secondary}>{item.accountHolderName}</span> : null}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        hidden: status !== '',
        cell: (item) => <StatusPill status={item.approvalStatus}>{payoutStatusLabel(item.approvalStatus)}</StatusPill>,
      },
      {
        key: 'createdAt',
        header: 'Created',
        cell: (item) => <span className={styles.created}>{item.createdAt ? formatDateTime(item.createdAt, 'dd MMM yyyy, HH:mm') : '—'}</span>,
      },
    ],
    [formatDateTime, status],
  )

  return (
    <Card body="table">
      {head}
      <div role="tabpanel" id={tabPanelId(PAYOUT_STATUS_TABS_ID, statusTab(status))} aria-labelledby={tabId(PAYOUT_STATUS_TABS_ID, statusTab(status))}>
        <DataTable
          columns={columns}
          rows={items}
          rowKey={(item) => item.id}
          label="Payout accounts"
          state={fetching ? 'loading' : 'ready'}
          empty={<EmptyState title="No payout accounts found" icon={<IconInbox size={20} stroke={strokeFor(20)} />} />}
          onRowActivate={onView}
          openRowKey={openId}
          card={(item) => ({
            title: item.user?.name || 'N/A',
            meta: `${payoutAccountLine(item)} · ${payoutStatusLabel(item.approvalStatus)}`,
          })}
          rowActions={(item) => ({
            primary: (
              <IconButton
                size="sm"
                label={`View details for payout account ${item.id}`}
                icon={<IconEye size={15} stroke={strokeFor(15)} />}
                onClick={() => onView(item)}
              />
            ),
          })}
        />
        {footer}
      </div>
    </Card>
  )
}
