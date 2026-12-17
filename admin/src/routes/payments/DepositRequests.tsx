import { useCallback, useMemo, useState } from 'react'
import { useQuery, useSubscription } from '@apollo/client'
import { useNavigate } from 'react-router-dom'
import { IconDownload, IconRefresh, IconSettings } from '@tabler/icons-react'
import {
  ADMIN_DEPOSIT_REQUEST_STATS,
  ADMIN_DEPOSIT_REQUESTS,
  DEPOSIT_REQUEST_UPDATED_SUBSCRIPTION,
} from '@/lib/graphql/deposits'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { useSearch } from '@/shared/hooks/useSearch'
import { MenuItem } from '@/ui/components/Menu'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Select } from '@/ui/components/Select'
import { strokeFor } from '@/ui/components/icons'
import { useMinuteClock } from './components/useMinuteClock'
import { useDepositRequestsExport } from './components/useRequestsExport'
import { DepositActions } from './deposits/DepositActions'
import { DepositDetail } from './deposits/DepositDetail'
import { formatWaiting, headMeta, pendingLine, waitingMinutes } from './queueModel'
import { QueueEmpty, QueueList, type QueueRowData } from './queue/QueueList'
import { QueueSplit } from './queue/QueueSplit'
import { QueueStrip } from './queue/QueueStrip'
import { QueueDateField, QueueToolbar } from './queue/QueueToolbar'
import { RequestHead } from './queue/RequestParts'
import { useQueuePaging, useQueueSelection } from './queue/useQueue'
import { useLinkedRequest } from './queue/useLinkedRequest'
import {
  buildDepositRequestFilter,
  depositDefaultRange,
  depositFlags,
  depositMethodLine,
  depositRangeOnTabChange,
  depositRowStatusLabel,
  getDepositPresetFromRange,
  getDepositRangeForPreset,
  isOpenDeposit,
  DEPOSIT_STATUS_TABS,
  type DepositDateRange,
  type DepositRequest,
} from './depositRequestsModel'
import styles from './queue/queue.module.css'

export type { DepositRequest } from './depositRequestsModel'

const ACCESS = [{ domain: 'payments.deposits', actions: ['view', 'approve', 'reject'] }]
const WHEN = 'd MMM, HH:mm'
const METHOD_OPTIONS = [
  { value: '', label: 'All methods' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CRYPTO', label: 'Crypto (USDT)' },
  { value: 'GATEWAY', label: 'Payment gateway' },
]

type ListData = { adminDepositRequests?: { items?: DepositRequest[]; total?: number } }
const itemsOf = (data: unknown) => (data as ListData | undefined)?.adminDepositRequests?.items

export default function DepositRequestsPage() {
  return (
    <RBACGuard required={ACCESS}>
      <DepositQueue />
    </RBACGuard>
  )
}

function toRow(request: DepositRequest): QueueRowData {
  return {
    id: request.id,
    name: request.user?.name || 'N/A',
    methodLine: depositMethodLine(request),
    flags: depositFlags(request),
    amount: request.amount,
    currency: request.currency,
    createdAt: request.createdAt,
    status: request.status,
    statusLabel: depositRowStatusLabel(request),
    waiting: request.status === 'PENDING',
  }
}

/** Deposits as the Split queue (the owner's pick of 2026-12-17): the list on the left, the payment to check beside
 *  it, the next one opening after each review. */
function DepositQueue() {
  const now = useMinuteClock()
  const navigate = useNavigate()
  const { formatDateTime } = useFormatDate()
  const [status, setStatus] = useState('PENDING')
  const [method, setMethod] = useState('')
  const { query, setQuery, debouncedQuery } = useSearch({ minLength: 2 })
  const [dateRange, setDateRange] = useState<DepositDateRange>(() => depositDefaultRange('PENDING'))
  const [revision, setRevision] = useState(0)

  const filter = useMemo(() => buildDepositRequestFilter(status, method, debouncedQuery, dateRange), [dateRange, debouncedQuery, method, status])
  const paging = useQueuePaging(JSON.stringify(filter))
  const { data, loading, refetch: refetchList } = useQuery<ListData>(ADMIN_DEPOSIT_REQUESTS, {
    variables: { input: { ...filter, offset: paging.offset, limit: paging.pageSize } },
    errorPolicy: 'all',
    pollInterval: 15000,
    fetchPolicy: 'cache-and-network',
  })
  const refetch = useCallback(() => {
    setRevision((value) => value + 1)
    return refetchList()
  }, [refetchList])
  const requests = useMemo(() => data?.adminDepositRequests?.items ?? [], [data])
  const total = data?.adminDepositRequests?.total ?? 0

  useSubscription(DEPOSIT_REQUEST_UPDATED_SUBSCRIPTION, {
    variables: { tenant: undefined },
    onData: useCallback((payload: { data?: { data?: { depositRequestUpdated?: unknown } } }) => {
      if (payload?.data?.data?.depositRequestUpdated) refetch().catch(() => {})
    }, [refetch]),
    onError: () => {},
  })

  const { data: statsData } = useQuery<{ adminDepositRequestStats?: { pending?: number } }>(ADMIN_DEPOSIT_REQUEST_STATS, { fetchPolicy: 'cache-only' })
  const pendingCount = statsData?.adminDepositRequestStats?.pending
  // The oldest request waiting for a reviewer: the last of the pending requests players sent (newest first).
  const { data: oldestData } = useQuery<ListData>(ADMIN_DEPOSIT_REQUESTS, {
    variables: { input: { status: 'PENDING', offset: Math.max(0, (pendingCount ?? 1) - 1), limit: 1 } },
    skip: !pendingCount,
    fetchPolicy: 'cache-and-network',
  })
  const oldestRequest = itemsOf(oldestData)?.[0]

  const queue = useQueueSelection<DepositRequest>({ rows: requests, loading, isOpen: isOpenDeposit, page: paging.page, setPage: paging.setPage })
  const { reset } = queue

  const changeStatus = (next: string) => {
    setDateRange((range) => depositRangeOnTabChange(status, next, range))
    setStatus(next)
    reset()
  }
  useLinkedRequest<DepositRequest>({
    param: 'depositId', query: ADMIN_DEPOSIT_REQUESTS, itemsOf, noun: 'Deposit request',
    onFound: (linked) => { setStatus(linked.status); setMethod(''); setDateRange({}); queue.hold(linked, true) },
  })

  const exportRequests = useDepositRequestsExport(total, filter, loading)
  const defaultPreset = getDepositPresetFromRange(depositDefaultRange(status))
  const filtered = Boolean(query) || Boolean(method) || getDepositPresetFromRange(dateRange) !== defaultPreset
  const clearAll = () => {
    setStatus('PENDING')
    setMethod('')
    setQuery('')
    setDateRange(depositDefaultRange('PENDING'))
    reset()
    void refetch()
  }

  const selected = queue.selected
  const detail = selected ? {
    title: `Deposit · #${selected.id}`,
    head: (
      <RequestHead kind="dep" id={selected.id} amount={selected.amount} currency={selected.currency} status={selected.status}
        statusLabel={depositRowStatusLabel(selected)}
        meta={headMeta({
          asked: formatDateTime(selected.createdAt, WHEN),
          waiting: selected.status === 'PENDING' ? formatWaiting(waitingMinutes(selected.createdAt, now)) : null,
          statusLabel: depositRowStatusLabel(selected),
          reviewed: selected.reviewedAt ? formatDateTime(selected.reviewedAt, WHEN) : null,
          reviewerName: selected.reviewerName,
        })} />
    ),
    body: <DepositDetail request={selected} />,
    foot: selected.status === 'PENDING' ? (
      <DepositActions key={`${selected.id}:${selected.status}`} request={selected} refetch={refetch} hold={queue.hold}
        advance={(id) => { const next = requests.some((row) => row.id !== id && isOpenDeposit(row)); queue.advance(id); return next }} />
    ) : null,
  } : null

  return (
    <Page maxWidth="wide">
      <PageHeader
        title="Deposits"
        sub={pendingLine(pendingCount)}
        menu={(
          <>
            <MenuItem icon={<IconRefresh size={15} stroke={strokeFor(15)} />} onSelect={() => void refetch()}>Refresh</MenuItem>
            <MenuItem icon={<IconDownload size={15} stroke={strokeFor(15)} />} disabled={exportRequests.disabled} onSelect={() => void exportRequests.run()}>
              {exportRequests.exporting ? 'Exporting…' : 'Export Excel'}
            </MenuItem>
            <MenuItem icon={<IconSettings size={15} stroke={strokeFor(15)} />} onSelect={() => navigate('/payments/methods')}>Payment methods</MenuItem>
          </>
        )}
      />
      <div className={styles.page}>
        <QueueStrip kind="dep" query={ADMIN_DEPOSIT_REQUEST_STATS} field="adminDepositRequestStats" now={now} revision={revision}
          oldest={oldestRequest ? { createdAt: oldestRequest.createdAt, name: oldestRequest.user?.name || 'N/A', amount: oldestRequest.amount, currency: oldestRequest.currency } : null} />
        <QueueToolbar label="Deposit status" idPrefix="deposit-status" tabs={DEPOSIT_STATUS_TABS} status={status} pendingCount={pendingCount}
          onStatus={changeStatus} query={query} onQuery={(value) => { setQuery(value); reset() }}
          searchLabel="Search deposit requests" placeholder="UTR, reference, name or request #"
          onClearAll={filtered ? clearAll : undefined}
          filters={(
            <>
              <Select label="Method" hideLabel size="sm" value={method} options={METHOD_OPTIONS} onChange={(value) => { setMethod(value); reset() }} />
              <QueueDateField status={status} range={dateRange} onChange={(range) => { setDateRange(range); reset() }}
                rangeFor={getDepositRangeForPreset} presetOf={getDepositPresetFromRange} defaultRange={depositDefaultRange} />
            </>
          )} />
        <QueueSplit
          waiting={pendingCount ?? 0}
          listEmpty={!loading && !requests.length}
          phoneOpen={queue.phoneOpen}
          onPhoneClose={queue.closePhone}
          detail={detail}
          list={(
            <QueueList label="Deposit requests" rows={requests.map(toRow)} selectedId={selected?.id ?? null} now={now} loading={loading}
              onSelect={queue.select} empty={<QueueEmpty pendingTab={status === 'PENDING'} plural="deposits" />}
              paging={{
                total, page: paging.page, pageSize: paging.pageSize,
                onPage: (page) => { paging.setPage(page); reset() },
                onPageSize: (size) => { paging.setPageSize(size); reset() },
              }} />
          )}
        />
      </div>
    </Page>
  )
}
