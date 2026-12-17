import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@apollo/client'
import { useNavigate } from 'react-router-dom'
import { IconDownload, IconRefresh, IconSettings } from '@tabler/icons-react'
import {
  ADMIN_WITHDRAWAL_REQUEST_STATS,
  ADMIN_WITHDRAWAL_REQUESTS,
  WITHDRAWAL_GATEWAY_CONFIG,
} from '@/lib/graphql/withdrawals'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { useSearch } from '@/shared/hooks/useSearch'
import { MenuItem } from '@/ui/components/Menu'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { strokeFor } from '@/ui/components/icons'
import { useMinuteClock } from './components/useMinuteClock'
import { useWithdrawalRequestsExport } from './components/useRequestsExport'
import { formatWaiting, headMeta, pendingLine, waitingMinutes } from './queueModel'
import { QueueEmpty, QueueList, type QueueRowData } from './queue/QueueList'
import { QueueSplit } from './queue/QueueSplit'
import { QueueStrip } from './queue/QueueStrip'
import { QueueDateField, QueueToolbar } from './queue/QueueToolbar'
import { RequestHead } from './queue/RequestParts'
import { useQueuePaging, useQueueSelection } from './queue/useQueue'
import { useLinkedRequest } from './queue/useLinkedRequest'
import { WithdrawalActions } from './withdrawals/WithdrawalActions'
import { WithdrawalDetail } from './withdrawals/WithdrawalDetail'
import {
  buildWithdrawalRequestFilter,
  gatewayPayoutActions,
  getWithdrawalPresetFromRange,
  getWithdrawalRangeForPreset,
  isOpenWithdrawal,
  withdrawalActionMode,
  withdrawalDefaultRange,
  withdrawalFlags,
  withdrawalMethodLine,
  withdrawalRangeOnTabChange,
  withdrawalStatusLabel,
  WITHDRAWAL_STATUS_TABS,
  type WithdrawalDateRange,
  type WithdrawalGatewayConfig,
  type WithdrawalRequest,
} from './withdrawalRequestsModel'
import { scopeAcceptsTenant } from './paymentWhitelabelScope'
import { usePaymentWhitelabelScope } from './usePaymentWhitelabelScope'
import styles from './queue/queue.module.css'

const ACCESS = [{ domain: 'payments.withdrawals', actions: ['view', 'approve', 'reject'] }]
const WHEN = 'd MMM, HH:mm'

type ListData = { adminWithdrawalRequests?: { items?: WithdrawalRequest[]; total?: number } }
const itemsOf = (data: unknown) => (data as ListData | undefined)?.adminWithdrawalRequests?.items

export default function WithdrawalRequestsPage() {
  return (
    <RBACGuard required={ACCESS}>
      <WithdrawalQueue />
    </RBACGuard>
  )
}

function toRow(request: WithdrawalRequest): QueueRowData {
  return {
    id: request.id,
    name: request.user?.name || 'N/A',
    methodLine: withdrawalMethodLine(request.account),
    flags: withdrawalFlags(request),
    amount: request.amount,
    currency: request.currency,
    createdAt: request.createdAt,
    status: request.status,
    statusLabel: withdrawalStatusLabel(request.status),
    waiting: request.status === 'PENDING',
  }
}

/** Withdrawals as the Split queue (the owner's pick of 2026-12-17): the list on the left, the request beside it,
 *  the next one opening after each action. */
function WithdrawalQueue() {
  const now = useMinuteClock()
  const navigate = useNavigate()
  const { formatDateTime } = useFormatDate()
  const scope = usePaymentWhitelabelScope()
  const [status, setStatus] = useState('PENDING')
  const { query, setQuery, debouncedQuery } = useSearch({ minLength: 2 })
  const [dateRange, setDateRange] = useState<WithdrawalDateRange>(() => withdrawalDefaultRange('PENDING'))
  const [revision, setRevision] = useState(0)

  const filter = useMemo(() => buildWithdrawalRequestFilter(status, debouncedQuery, dateRange), [dateRange, debouncedQuery, status])
  const paging = useQueuePaging(`${JSON.stringify(filter)}|${scope.key}`)
  const { data, loading, refetch: refetchList } = useQuery<ListData>(ADMIN_WITHDRAWAL_REQUESTS, {
    variables: { input: { ...filter, offset: paging.offset, limit: paging.pageSize } },
    errorPolicy: 'all',
    pollInterval: 15000,
    fetchPolicy: 'cache-and-network',
  })
  const refetch = useCallback(() => {
    setRevision((value) => value + 1)
    return refetchList()
  }, [refetchList])
  const requests = useMemo(() => data?.adminWithdrawalRequests?.items ?? [], [data])
  const total = data?.adminWithdrawalRequests?.total ?? 0

  // The strip loads the statistics; the header and the Pending tab read its answer for the count.
  const { data: statsData } = useQuery<{ adminWithdrawalRequestStats?: { pending?: number } }>(ADMIN_WITHDRAWAL_REQUEST_STATS, { fetchPolicy: 'cache-only' })
  const pendingCount = statsData?.adminWithdrawalRequestStats?.pending
  // The oldest pending request is the last one of the Pending list (newest first).
  const { data: oldestData } = useQuery<ListData>(ADMIN_WITHDRAWAL_REQUESTS, {
    variables: { input: { status: 'PENDING', offset: Math.max(0, (pendingCount ?? 1) - 1), limit: 1 } },
    skip: !pendingCount,
    fetchPolicy: 'cache-and-network',
  })
  const oldestRequest = itemsOf(oldestData)?.[0]

  const queue = useQueueSelection<WithdrawalRequest>({ rows: requests, loading, isOpen: isOpenWithdrawal, page: paging.page, setPage: paging.setPage })
  const { reset } = queue
  // A switch of payment whitelabel starts over: an open payout belongs to the previous site.
  useEffect(() => { reset() }, [scope.key, reset])

  const { data: gatewayData } = useQuery(WITHDRAWAL_GATEWAY_CONFIG, { skip: scope.selectionRequired, fetchPolicy: 'cache-and-network' })
  const gatewayConfig = (gatewayData?.withdrawalGatewayConfig ?? null) as WithdrawalGatewayConfig | null
  // An answer cached from another whitelabel never offers payouts on this one.
  const gatewayReady = Boolean(gatewayConfig) && scopeAcceptsTenant(scope, gatewayConfig?.tenant)

  const changeStatus = (next: string) => {
    setDateRange((range) => withdrawalRangeOnTabChange(status, next, range))
    setStatus(next)
    reset()
  }
  useLinkedRequest<WithdrawalRequest>({
    param: 'withdrawalId', query: ADMIN_WITHDRAWAL_REQUESTS, itemsOf, noun: 'Withdrawal request',
    // opened on its own tab, every date, so the list around it is its kind
    onFound: (linked) => { setStatus(linked.status); setDateRange({}); queue.hold(linked, true) },
  })

  const exportRequests = useWithdrawalRequestsExport(total, filter, loading)
  const defaultPreset = getWithdrawalPresetFromRange(withdrawalDefaultRange(status))
  const filtered = Boolean(query) || getWithdrawalPresetFromRange(dateRange) !== defaultPreset
  const clearAll = () => {
    setStatus('PENDING')
    setQuery('')
    setDateRange(withdrawalDefaultRange('PENDING'))
    reset()
    void refetch()
  }

  const selected = queue.selected
  const payout = selected
    ? gatewayPayoutActions(selected, { payoutEnabled: Boolean(gatewayConfig?.payoutEnabled), ready: gatewayReady, readOnly: scope.readOnly })
    : null
  const detail = selected ? {
    title: `Withdrawal · #${selected.id}`,
    head: (
      <RequestHead kind="wd" id={selected.id} amount={selected.amount} currency={selected.currency} status={selected.status}
        statusLabel={withdrawalStatusLabel(selected.status)}
        meta={headMeta({
          asked: formatDateTime(selected.createdAt, WHEN),
          waiting: selected.status === 'PENDING' ? formatWaiting(waitingMinutes(selected.createdAt, now)) : null,
          statusLabel: withdrawalStatusLabel(selected.status),
          reviewed: selected.reviewedAt ? formatDateTime(selected.reviewedAt, WHEN) : null,
          reviewerName: selected.reviewerName,
        })} />
    ),
    body: <WithdrawalDetail request={selected} payout={payout} ready={gatewayReady} />,
    foot: withdrawalActionMode(selected, payout) === 'none' ? null : (
      <WithdrawalActions key={`${selected.id}:${selected.status}`} request={selected} payout={payout} current={scope.isCurrent} refetch={refetch}
        advance={(id) => { const next = requests.some((row) => row.id !== id && isOpenWithdrawal(row)); queue.advance(id); return next }}
        hold={queue.hold}
        toProcessing={(request) => { if (status !== 'PROCESSING') changeStatus('PROCESSING'); queue.hold(request) }} />
    ),
  } : null

  return (
    <Page maxWidth="wide">
      <PageHeader
        title="Withdrawals"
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
        <QueueStrip kind="wd" query={ADMIN_WITHDRAWAL_REQUEST_STATS} field="adminWithdrawalRequestStats" now={now} revision={revision}
          oldest={oldestRequest ? { createdAt: oldestRequest.createdAt, name: oldestRequest.user?.name || 'N/A', amount: oldestRequest.amount, currency: oldestRequest.currency } : null} />
        <QueueToolbar label="Withdrawal status" idPrefix="withdrawal-status" tabs={WITHDRAWAL_STATUS_TABS} status={status} pendingCount={pendingCount}
          onStatus={changeStatus} query={query} onQuery={(value) => { setQuery(value); reset() }}
          searchLabel="Search withdrawal requests" placeholder="Name, phone, email or request #"
          onClearAll={filtered ? clearAll : undefined}
          filters={(
            <QueueDateField status={status} range={dateRange} onChange={(range) => { setDateRange(range); reset() }}
              rangeFor={getWithdrawalRangeForPreset} presetOf={getWithdrawalPresetFromRange} defaultRange={withdrawalDefaultRange} />
          )} />
        <QueueSplit
          waiting={pendingCount ?? 0}
          listEmpty={!loading && !requests.length}
          phoneOpen={queue.phoneOpen}
          onPhoneClose={queue.closePhone}
          detail={detail}
          list={(
            <QueueList label="Withdrawal requests" rows={requests.map(toRow)} selectedId={selected?.id ?? null} now={now} loading={loading}
              onSelect={queue.select} empty={<QueueEmpty pendingTab={status === 'PENDING'} plural="withdrawals" />}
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
