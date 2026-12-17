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
import { formatWaiting, statusTab, waitingMinutes } from '../queueModel'
import {
  DELETED_ACCOUNT_HINT,
  DELETED_ACCOUNT_LABEL,
  WITHDRAWAL_STATUS_TABS_ID,
  withdrawalAccountTitle,
  withdrawalMethodLine,
  withdrawalStatusLabel,
  type WithdrawalRequest,
} from '../withdrawalRequestsModel'
import { PlayerCell, RequestAmount, WaitingAge } from './queueCells'
import { useMinuteClock } from './useMinuteClock'
import styles from './RequestQueue.module.css'

// The export utility reads the row type from here, as it always has.
export type { WithdrawalRequest } from '../withdrawalRequestsModel'

type WithdrawalRequestsTableProps = {
  requests: WithdrawalRequest[]
  fetching: boolean
  /** The status in force ('' for every status): Status shows only on the All tab, Waiting only on Pending. */
  status: string
  onView: (request: WithdrawalRequest) => void
  /** The card's head: the status tabs, the period field and the search. */
  head?: ReactNode
  footer?: ReactNode
  /** The request open in the drawer, marked in the table. */
  openId?: string
}

function MethodCell({ account }: { account: WithdrawalRequest['account'] }) {
  return (
    <span className={styles.method}>
      <span className={styles.methodText} title={withdrawalAccountTitle(account)}>
        {withdrawalMethodLine(account)}
      </span>
      {account?.deletedAt ? (
        <StatusPill tone="neg" title={DELETED_ACCOUNT_HINT}>{DELETED_ACCOUNT_LABEL}</StatusPill>
      ) : null}
    </span>
  )
}

/** The withdrawal queue: one line per request, the drawer for the rest. The card carries no title, since the
 *  toolbar names the page and counts what is pending. */
export function WithdrawalRequestsTable({
  requests,
  fetching,
  status,
  onView,
  head,
  footer,
  openId,
}: WithdrawalRequestsTableProps) {
  const { formatDateTime } = useFormatDate()
  const now = useMinuteClock()
  const pending = status === 'PENDING'

  const columns = useMemo<DataTableColumn<WithdrawalRequest>[]>(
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
        cell: (request) => <MethodCell account={request.account} />,
      },
      {
        key: 'status',
        header: 'Status',
        cell: (request) => <StatusPill status={request.status}>{withdrawalStatusLabel(request.status)}</StatusPill>,
        hidden: status !== '',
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
    [formatDateTime, now, pending, status],
  )

  return (
    <Card body="table">
      {head}
      <div
        role="tabpanel"
        id={tabPanelId(WITHDRAWAL_STATUS_TABS_ID, statusTab(status))}
        aria-labelledby={tabId(WITHDRAWAL_STATUS_TABS_ID, statusTab(status))}
      >
        <DataTable
          columns={columns}
          rows={requests}
          rowKey={(request) => request.id}
          label="Withdrawal requests"
          state={fetching ? 'loading' : 'ready'}
          empty={<EmptyState title="No withdrawal requests found" icon={<IconInbox size={20} stroke={strokeFor(20)} />} />}
          onRowActivate={onView}
          openRowKey={openId}
          card={(request) => ({
            title: request.user?.name || 'N/A',
            value: <RequestAmount amount={request.amount} currency={request.currency} />,
            meta: pending
              ? `${withdrawalMethodLine(request.account)} · ${formatWaiting(waitingMinutes(request.createdAt, now))}`
              : `${withdrawalMethodLine(request.account)} · ${withdrawalStatusLabel(request.status)}`,
          })}
          rowActions={(request) => ({
            primary: (
              <IconButton
                size="sm"
                label={`View details for withdrawal ${request.id}`}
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
