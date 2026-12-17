import { useMemo, type ReactNode } from 'react'
import { IconEye, IconInbox } from '@tabler/icons-react'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { Card } from '@/ui/components/Card'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { strokeFor } from '@/ui/components/icons'
import { StatusPill } from '@/ui/components/StatusPill'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import type { DepositRequest } from '../DepositRequests'
import {
  DEPOSIT_STATUS_TABS_ID,
  depositRowMethodLabel,
  depositRowStatusLabel,
  depositRowsMixStatuses,
  depositUtrLine,
} from '../depositRequestsModel'
import { formatWaiting, statusTab, waitingMinutes } from '../queueModel'
import { PlayerCell, RequestAmount, WaitingAge } from './queueCells'
import { useMinuteClock } from './useMinuteClock'
import styles from './RequestQueue.module.css'

type DepositRequestsTableProps = {
  requests: DepositRequest[]
  fetching: boolean
  /** The status in force ('' for every status): Waiting shows only on Pending. */
  status: string
  onView: (request: DepositRequest) => void
  /** The card's head: the status tabs, the period field, Filters and the search. */
  head?: ReactNode
  footer?: ReactNode
  /** The request open in the drawer, marked in the table. */
  openId?: string
}

/** The method in one line and the UTR (a crypto TxID cut to its ends) under it. */
function MethodCell({ request }: { request: DepositRequest }) {
  const utr = depositUtrLine(request)
  return (
    <span className={styles.stack}>
      <span className={styles.methodText}>{depositRowMethodLabel(request)}</span>
      {utr ? <span className={styles.secondary} title={utr.title}>{utr.text}</span> : null}
    </span>
  )
}

/** The deposit queue: one line per request, the drawer for the rest (the reference ID, the payment proof). The
 *  card carries no title, since the toolbar names the page and counts what is pending. */
export function DepositRequestsTable({
  requests,
  fetching,
  status,
  onView,
  head,
  footer,
  openId,
}: DepositRequestsTableProps) {
  const { formatDateTime } = useFormatDate()
  const now = useMinuteClock()
  const pending = status === 'PENDING'
  const showStatus = depositRowsMixStatuses(status, requests)

  const columns = useMemo<DataTableColumn<DepositRequest>[]>(
    () => [
      {
        key: 'user',
        header: 'Player',
        cell: (request) => <PlayerCell user={request.user} />,
        minWidth: 160,
      },
      {
        key: 'amount',
        header: 'Amount',
        cell: (request) => <RequestAmount amount={request.amount} currency={request.currency} />,
        align: 'right',
      },
      {
        key: 'method',
        header: 'Method',
        cell: (request) => <MethodCell request={request} />,
      },
      {
        key: 'status',
        header: 'Status',
        cell: (request) => <StatusPill status={request.status}>{depositRowStatusLabel(request)}</StatusPill>,
        hidden: !showStatus,
      },
      pending
        ? {
            key: 'waiting',
            header: 'Waiting',
            cell: (request) => <WaitingAge createdAt={request.createdAt} now={now} />,
          }
        : {
            key: 'createdAt',
            header: 'Created',
            cell: (request) => (
              <span className={styles.created}>{formatDateTime(request.createdAt, 'dd MMM yyyy, HH:mm')}</span>
            ),
          },
    ],
    [formatDateTime, now, pending, showStatus],
  )

  return (
    <Card body="table">
      {head}
      <div
        role="tabpanel"
        id={tabPanelId(DEPOSIT_STATUS_TABS_ID, statusTab(status))}
        aria-labelledby={tabId(DEPOSIT_STATUS_TABS_ID, statusTab(status))}
      >
        <DataTable
          columns={columns}
          rows={requests}
          rowKey={(request) => request.id}
          label="Deposit requests"
          state={fetching ? 'loading' : 'ready'}
          empty={<EmptyState title="No deposit requests found" icon={<IconInbox size={20} stroke={strokeFor(20)} />} />}
          onRowActivate={onView}
          openRowKey={openId}
          card={(request) => ({
            title: request.user?.name || 'N/A',
            value: <RequestAmount amount={request.amount} currency={request.currency} />,
            meta: pending
              ? `${depositRowMethodLabel(request)} · ${formatWaiting(waitingMinutes(request.createdAt, now))}`
              : `${depositRowMethodLabel(request)} · ${depositRowStatusLabel(request)}`,
          })}
          rowActions={(request) => ({
            primary: (
              <IconButton
                size="sm"
                label={`View details for deposit ${request.id}`}
                icon={<IconEye size={15} stroke={strokeFor(15)} />}
                onClick={() => onView(request)}
              />
            ),
          })}
        />
        {footer}
      </div>
    </Card>
  )
}
