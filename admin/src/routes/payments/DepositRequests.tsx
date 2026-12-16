import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useMutation, useQuery, useSubscription } from '@apollo/client'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  IconCheck,
  IconCreditCard,
  IconCurrencyRupee,
  IconCurrencyTether,
  IconDownload,
  IconExternalLink,
  IconInfoCircle,
  IconMessage,
  IconNote,
  IconPencil,
  IconPhoto,
  IconReceipt,
  IconRefresh,
  IconSettings,
  IconUser,
  IconX,
} from '@tabler/icons-react'
import {
  ADMIN_DEPOSIT_REQUEST_STATS,
  ADMIN_DEPOSIT_REQUESTS,
  APPROVE_DEPOSIT_REQUEST,
  DEPOSIT_REQUEST_UPDATED_SUBSCRIPTION,
  REJECT_DEPOSIT_REQUEST,
} from '@/lib/graphql/deposits'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { useSearch } from '@/shared/hooks/useSearch'
import { Button } from '@/ui/components/Button'
import { confirm } from '@/ui/components/confirm'
import { CopyButton } from '@/ui/components/CopyButton'
import { DescriptionList } from '@/ui/components/DescriptionList'
import { Drawer } from '@/ui/components/Drawer'
import { MenuItem } from '@/ui/components/Menu'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Pagination } from '@/ui/components/Pagination'
import { Badge } from '@/ui/components/Badge'
import { StatusPill } from '@/ui/components/StatusPill'
import { Textarea } from '@/ui/components/Textarea'
import { toast } from '@/ui/components/toast'
import { strokeFor } from '@/ui/components/icons'
import { DepositRequestsFiltersBar } from './components/DepositRequestsFiltersBar'
import { DepositRequestsProofPreview } from './components/DepositRequestsProof'
import { DepositRequestsStatsCards } from './components/DepositRequestsStatsCards'
import { DepositRequestsTable } from './components/DepositRequestsTable'
import { useDepositRequestsExport } from './components/useRequestsExport'
import { pendingLine, rangeSummary } from './queueModel'
import {
  approveConfirmDescription,
  buildDepositRequestFilter,
  canReviewDeposit,
  cryptoDepositSummary,
  depositRowMethodLabel,
  depositRowStatusLabel,
  gatewayDepositNotice,
  gatewayStatusLabel,
  depositDefaultRange,
  depositRangeOnTabChange,
  hasDepositProof,
  type DepositDateRange,
  type DepositRequest as DepositRequestRecord,
} from './depositRequestsModel'
import styles from './DepositRequests.module.css'

export type { DepositRequest } from './depositRequestsModel'

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const
const DEPOSIT_ACCESS_REQUIREMENT = [
  { domain: 'payments.deposits', actions: ['view', 'approve', 'reject'] },
]

function DrawerSection({
  icon,
  title,
  children,
}: {
  icon: ReactNode
  title: string
  children: ReactNode
}) {
  return (
    <section className={styles.drawerSection} aria-labelledby={`deposit-${title.toLowerCase().replace(/\s+/g, '-')}`}>
      <header className={styles.sectionHeader}>
        <span className={styles.sectionIcon} aria-hidden="true">{icon}</span>
        <h3 id={`deposit-${title.toLowerCase().replace(/\s+/g, '-')}`} className={styles.sectionTitle}>
          {title}
        </h3>
      </header>
      {children}
    </section>
  )
}

export default function DepositRequestsPage() {
  return (
    <RBACGuard required={DEPOSIT_ACCESS_REQUIREMENT}>
      <DepositRequestsContent />
    </RBACGuard>
  )
}

function DepositRequestsContent() {
  const [selectedRequest, setSelectedRequest] = useState<DepositRequestRecord | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [status, setStatus] = useState('PENDING')
  const [method, setMethod] = useState('')
  const { query, setQuery, debouncedQuery } = useSearch({ minLength: 2 })
  const [dateRange, setDateRange] = useState<DepositDateRange>(
    () => depositDefaultRange('PENDING'),
  )
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [rejectNote, setRejectNote] = useState('')
  const [approveNote, setApproveNote] = useState('')
  const approveNoteRef = useRef<HTMLTextAreaElement>(null)
  const drawerTriggerRef = useRef<HTMLElement | null>(null)
  const navigate = useNavigate()
  const { formatAmount } = useCurrency()
  const { formatDateTime } = useFormatDate()

  const changeStatus = (next: string) => {
    setDateRange((range) => depositRangeOnTabChange(status, next, range))
    setStatus(next)
  }

  const handleDateRangeChange = (range: DepositDateRange | null) => {
    if (range?.from && range.to) setDateRange({ from: range.from, to: range.to })
    else setDateRange({})
  }

  const queryVariables = useMemo(
    () => buildDepositRequestFilter(status, method, debouncedQuery, dateRange),
    [dateRange, debouncedQuery, method, status],
  )

  const [statsRevision, setStatsRevision] = useState(0)
  const { data, loading, refetch: refetchList } = useQuery(ADMIN_DEPOSIT_REQUESTS, {
    variables: {
      input: {
        ...queryVariables,
        offset: (currentPage - 1) * pageSize,
        limit: pageSize,
      },
    },
    errorPolicy: 'all',
    pollInterval: 15000,
    fetchPolicy: 'cache-and-network',
  })
  const refetch = useCallback(() => {
    setStatsRevision(value => value + 1)
    return refetchList()
  }, [refetchList])
  // The stat strip loads the statistics; the toolbar and the Pending tab read its answer for the pending count.
  const { data: statsData } = useQuery<{ adminDepositRequestStats?: { pending?: number } }>(
    ADMIN_DEPOSIT_REQUEST_STATS,
    { fetchPolicy: 'cache-only' },
  )
  const pendingCount = statsData?.adminDepositRequestStats?.pending


  useSubscription(DEPOSIT_REQUEST_UPDATED_SUBSCRIPTION, {
    variables: { tenant: undefined },
    onData: useCallback((payload: { data?: { data?: { depositRequestUpdated?: unknown } } }) => {
      if (payload?.data?.data?.depositRequestUpdated) refetch().catch(() => {})
    }, [refetch]),
    onError: () => {},
  })

  useEffect(() => {
    setCurrentPage(1)
  }, [dateRange.from, dateRange.to, debouncedQuery, method, status])

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false)
    setSelectedRequest(null)
    setRejectNote('')
    setApproveNote('')
  }, [])

  /* ---- Task links ---- */
  // A deposit task links to ?depositId=…: that request opens over the list (which keeps its own filters).
  // Closing it drops the link, so a refresh does not open it again. The lookup names the request by its id,
  // so it is found whatever its age or status (FIN-04: it used to search only the 100 newest requests).
  const [searchParams, setSearchParams] = useSearchParams()
  const linkedId = searchParams.get('depositId')?.trim() || null
  const { data: linkedData, loading: linkedLoading } = useQuery(ADMIN_DEPOSIT_REQUESTS, {
    variables: { input: { id: linkedId, offset: 0, limit: 1 } },
    skip: !linkedId,
    fetchPolicy: 'network-only',
  })
  const [linkedOpen, setLinkedOpen] = useState(false)
  const handledLinkRef = useRef<string | null>(null)
  const dropLink = useCallback(() => {
    setSearchParams((params) => {
      const next = new URLSearchParams(params)
      next.delete('depositId')
      return next
    }, { replace: true })
  }, [setSearchParams])

  useEffect(() => {
    if (!linkedId) {
      handledLinkRef.current = null
      return
    }
    if (linkedLoading || !linkedData || handledLinkRef.current === linkedId) return
    handledLinkRef.current = linkedId
    const items = (linkedData.adminDepositRequests?.items ?? []) as DepositRequestRecord[]
    const linked = items.find((item) => String(item.id) === linkedId)
    if (!linked) {
      toast({
        message: `Deposit request #${linkedId} was not found`,
        tone: 'warn',
      })
      dropLink()
      return
    }
    drawerTriggerRef.current = null
    setSelectedRequest(linked)
    setDrawerOpen(true)
    setLinkedOpen(true)
  }, [dropLink, linkedData, linkedId, linkedLoading])

  useEffect(() => {
    if (drawerOpen || !linkedOpen) return
    setLinkedOpen(false)
    dropLink()
  }, [drawerOpen, dropLink, linkedOpen])

  const [approveRequest, { loading: approving }] = useMutation(APPROVE_DEPOSIT_REQUEST, {
    context: { skipNotification: true },
    onCompleted: (result) => {
      if (!result?.approveDepositRequest?.success) return
      toast({
        message: result.approveDepositRequest.message || 'Deposit approved successfully',
        tone: 'ok',
      })
      void refetch()
      setDrawerOpen(false)
      setSelectedRequest(null)
      setApproveNote('')
    },
    onError: (error) => {
      toast({ message: error.message || 'Failed to approve deposit request', tone: 'error' })
    },
  })

  const [rejectRequest, { loading: rejecting }] = useMutation(REJECT_DEPOSIT_REQUEST, {
    context: { skipNotification: true },
    onCompleted: (result) => {
      if (!result?.rejectDepositRequest?.success) return
      toast({
        message: result.rejectDepositRequest.message || 'Deposit rejected successfully',
        tone: 'ok',
      })
      void refetch()
      setDrawerOpen(false)
      setSelectedRequest(null)
      setRejectNote('')
    },
    onError: (error) => {
      toast({ message: error.message || 'Failed to reject deposit request', tone: 'error' })
    },
  })

  const handleView = (request: DepositRequestRecord) => {
    if (typeof HTMLElement !== 'undefined' && document.activeElement instanceof HTMLElement) {
      drawerTriggerRef.current = document.activeElement
    }
    setSelectedRequest(request)
    setDrawerOpen(true)
  }

  const handleApprove = async () => {
    if (!selectedRequest) return
    const note = approveNote.trim()
    if (!note) {
      toast({ message: 'Please provide a remark before approving', tone: 'error' })
      return
    }

    await confirm({
      title: 'Approve deposit request',
      description: approveConfirmDescription(selectedRequest, formatAmount),
      confirmLabel: 'Yes, approve',
      cancelLabel: 'Cancel',
      onConfirm: async () => {
        const result = await approveRequest({ variables: { input: { id: selectedRequest.id, note } } })
        if (!result.data?.approveDepositRequest?.success) {
          throw new Error(
            result.data?.approveDepositRequest?.message || 'Failed to approve deposit request',
          )
        }
      },
    })
  }

  const handleReject = async () => {
    if (!selectedRequest) return
    await confirm({
      title: 'Reject deposit request',
      description: 'Are you sure you want to reject this deposit?',
      confirmLabel: 'Yes, reject',
      cancelLabel: 'Cancel',
      tone: 'danger',
      onConfirm: async () => {
        const result = await rejectRequest({
          variables: {
            input: {
              id: selectedRequest.id,
              note: rejectNote.trim() || null,
            },
          },
        })
        if (!result.data?.rejectDepositRequest?.success) {
          throw new Error(
            result.data?.rejectDepositRequest?.message || 'Failed to reject deposit request',
          )
        }
      },
    })
  }

  const requests: DepositRequestRecord[] = data?.adminDepositRequests?.items ?? []
  const total = data?.adminDepositRequests?.total ?? 0
  const exportRequests = useDepositRequestsExport(total, queryVariables, loading)
  // A gateway deposit is credited only when WeLivePay confirms it: it is never approved or rejected by hand.
  const isPending = canReviewDeposit(selectedRequest)
  const gatewayInfo = selectedRequest?.gateway ?? null
  const gatewayItems = gatewayInfo
    ? [
        { key: 'gateway-provider', term: 'Provider', value: gatewayInfo.provider === 'WELIVEPAY' ? 'WeLivePay' : gatewayInfo.provider },
        {
          key: 'gateway-name',
          term: 'Gateway',
          value: gatewayInfo.gatewayName === gatewayInfo.gateway
            ? gatewayInfo.gateway
            : <>{gatewayInfo.gatewayName} <code className={styles.code}>{gatewayInfo.gateway}</code></>,
        },
        {
          key: 'gateway-order',
          term: 'Gateway order ID',
          value: (
            <span className={styles.hashValue}>
              <code className={styles.code}>{gatewayInfo.orderId}</code>
              <CopyButton size="sm" value={gatewayInfo.orderId} label="Copy gateway order ID" copiedLabel="Gateway order ID copied" errorLabel="Failed to copy" />
            </span>
          ),
        },
        {
          key: 'gateway-status',
          term: 'Payment status',
          value: (
            <StatusPill tone={gatewayInfo.status === 'success' ? 'ok' : gatewayInfo.status === 'pending' ? 'warn' : 'muted'}>
              {gatewayStatusLabel(gatewayInfo.status)}
            </StatusPill>
          ),
        },
        { key: 'gateway-utr', term: 'Gateway UTR / Txn Ref', value: gatewayInfo.txnRef ? <code className={styles.code}>{gatewayInfo.txnRef}</code> : '—' },
        ...(gatewayInfo.expiresAt
          ? [{
              key: 'gateway-expires',
              term: 'Checkout expires',
              value: <time dateTime={gatewayInfo.expiresAt}>{formatDateTime(gatewayInfo.expiresAt, 'dd MMM yyyy, HH:mm:ss')}</time>,
            }]
          : []),
      ]
    : []
  // A crypto deposit is checked on the chain: its TxID (held in utr) and quote get a section of their own.
  const isCrypto = selectedRequest?.method === 'CRYPTO'
  const cryptoSummary = selectedRequest && isCrypto ? cryptoDepositSummary(selectedRequest, formatAmount) : null

  const cryptoItems = cryptoSummary
    ? [
        { key: 'usdt', term: 'USDT to Receive', value: <strong className={styles.usdt}>{cryptoSummary.usdt}</strong> },
        { key: 'network', term: 'Network', value: cryptoSummary.network },
        { key: 'rate', term: 'Rate', value: cryptoSummary.rate },
        ...(cryptoSummary.bonus ? [{ key: 'bonus', term: 'Bonus', value: cryptoSummary.bonus }] : []),
        {
          key: 'txid',
          term: 'TxID',
          value: cryptoSummary.txHash ? (
            <span className={styles.hashValue}>
              <code className={styles.code}>{cryptoSummary.txHash}</code>
              <CopyButton
                size="sm"
                value={cryptoSummary.txHash}
                label="Copy TxID"
                copiedLabel="TxID copied"
                errorLabel="Failed to copy"
              />
            </span>
          ) : '—',
        },
        ...(cryptoSummary.explorerUrl
          ? [{
              key: 'explorer',
              term: 'Explorer',
              value: (
                <a className={styles.explorerLink} href={cryptoSummary.explorerUrl} target="_blank" rel="noopener noreferrer">
                  View on explorer
                  <IconExternalLink size={14} stroke={strokeFor(14)} aria-hidden="true" />
                </a>
              ),
            }]
          : []),
      ]
    : []

  const transactionItems = selectedRequest
    ? [
        { key: 'request-id', term: 'Request ID', value: <code className={styles.code}>{selectedRequest.id}</code> },
        ...(selectedRequest.utr && !isCrypto
          ? [{ key: 'utr', term: 'UTR number', value: <code className={styles.code}>{selectedRequest.utr}</code> }]
          : []),
        // For CRYPTO the reference repeats the TxID shown in the crypto section.
        ...(selectedRequest.referenceId && !isCrypto
          ? [{ key: 'reference-id', term: 'Reference ID', value: <code className={styles.code}>{selectedRequest.referenceId}</code> }]
          : []),
        {
          key: 'status',
          term: 'Status',
          value: (
            <StatusPill status={selectedRequest.status}>
              {depositRowStatusLabel(selectedRequest)}
            </StatusPill>
          ),
        },
        {
          key: 'created-at',
          term: 'Created at',
          value: (
            <time dateTime={selectedRequest.createdAt}>
              {formatDateTime(selectedRequest.createdAt, 'dd MMM yyyy, HH:mm:ss')}
            </time>
          ),
        },
        ...(selectedRequest.reviewedAt
          ? [{
              key: 'reviewed-at',
              term: 'Reviewed at',
              value: (
                <time dateTime={selectedRequest.reviewedAt}>
                  {formatDateTime(selectedRequest.reviewedAt, 'dd MMM yyyy, HH:mm:ss')}
                </time>
              ),
            }]
          : []),
        ...(selectedRequest.walletTxnId
          ? [{ key: 'wallet-txn-id', term: 'Wallet txn ID', value: <code className={styles.code}>{selectedRequest.walletTxnId}</code> }]
          : []),
        ...(selectedRequest.bonusWalletTxnId
          ? [{ key: 'bonus-txn-id', term: 'Bonus txn ID', value: <code className={styles.code}>{selectedRequest.bonusWalletTxnId}</code> }]
          : []),
      ]
    : []

  return (
    <Page maxWidth="wide">
        <PageHeader
          title="Deposits"
          sub={pendingLine(pendingCount)}
          menu={(
            <>
              <MenuItem icon={<IconRefresh size={15} stroke={strokeFor(15)} />} onSelect={() => void refetch()}>
                Refresh
              </MenuItem>
              <MenuItem
                icon={<IconDownload size={15} stroke={strokeFor(15)} />}
                disabled={exportRequests.disabled}
                onSelect={() => void exportRequests.run()}
              >
                {exportRequests.exporting ? 'Exporting…' : 'Export Excel'}
              </MenuItem>
              <MenuItem icon={<IconSettings size={15} stroke={strokeFor(15)} />} onSelect={() => navigate('/payments/methods')}>
                Payment methods
              </MenuItem>
            </>
          )}
        />

        <div className={styles.content}>
          <DepositRequestsStatsCards revision={statsRevision} />

          <DepositRequestsTable
            requests={requests}
            fetching={loading}
            status={status}
            onView={handleView}
            openId={drawerOpen ? selectedRequest?.id : undefined}
            head={(
              <DepositRequestsFiltersBar
                status={status}
                method={method}
                query={query}
                dateRange={dateRange}
                pendingCount={pendingCount}
                onChangeStatus={changeStatus}
                onChangeMethod={setMethod}
                onChangeQuery={setQuery}
                onChangeDateRange={handleDateRangeChange}
                onClearAll={() => {
                  setStatus('PENDING')
                  setMethod('')
                  setQuery('')
                  setDateRange(depositDefaultRange('PENDING'))
                  setCurrentPage(1)
                  void refetch()
                }}
              />
            )}
            footer={(
              <Pagination loading={loading}
                current={currentPage}
                pageSize={pageSize}
                total={total}
                onChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemName="requests"
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                formatSummary={rangeSummary}
                variant="embedded"
              />
            )}
          />
        </div>

        <Drawer
          title={`Deposit request${selectedRequest?.id ? ` - #${selectedRequest.id}` : ''}`}
          sub="Review the payment evidence and request details before taking action."
          size="md"
          open={drawerOpen}
          onOpenChange={(open) => {
            if (!open) closeDrawer()
          }}
          initialFocus={isPending ? approveNoteRef : undefined}
          themeFrom={drawerTriggerRef}
          restoreFocusTo={drawerTriggerRef}
          footer={selectedRequest ? (
            <div className={styles.drawerFooter}>
              <p className={styles.footerHint}>
                <IconInfoCircle size={15} stroke={strokeFor(15)} aria-hidden="true" />
                {isPending
                  ? (!approveNote.trim() ? 'Enter remark to approve' : 'Review and process this request')
                  : gatewayInfo
                    ? gatewayDepositNotice(gatewayInfo)
                    : `This request has been ${selectedRequest.status.toLowerCase()}`}
              </p>
              <div className={styles.footerActions}>
                {isPending ? (
                  <>
                    <Button size="sm" onClick={closeDrawer}>Cancel</Button>
                    <Button
                      variant="danger"
                      size="sm"
                      icon={<IconX size={15} stroke={strokeFor(15)} />}
                      loading={rejecting}
                      disabled={approving}
                      onClick={() => void handleReject()}
                    >
                      Reject
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<IconCheck size={15} stroke={strokeFor(15)} />}
                      disabled={!approveNote.trim() || rejecting}
                      loading={approving}
                      onClick={() => void handleApprove()}
                    >
                      Approve deposit
                    </Button>
                  </>
                ) : (
                  <Button size="sm" onClick={closeDrawer}>Close</Button>
                )}
              </div>
            </div>
          ) : undefined}
        >
          {selectedRequest ? (
            <div className={styles.drawerContent}>
              <section className={styles.userSummary} aria-label="Player">
                <span className={styles.heroIcon} aria-hidden="true">
                  <IconUser size={20} stroke={strokeFor(20)} />
                </span>
                <div className={styles.summaryCopy}>
                  <strong>{selectedRequest.user?.name || 'N/A'}</strong>
                  <span>{selectedRequest.user?.email || selectedRequest.user?.phone || 'No contact info'}</span>
                </div>
                {selectedRequest.user?.id ? (
                  <Link className={styles.profileLink} to={`/players/profile/${selectedRequest.user.id}`}>
                    View profile
                  </Link>
                ) : null}
              </section>

              <section className={styles.amountSummary} aria-label="Deposit summary">
                <span className={styles.heroIcon} aria-hidden="true">
                  <IconCurrencyRupee size={20} stroke={strokeFor(20)} />
                </span>
                <div className={styles.summaryCopy}>
                  <span>Deposit amount</span>
                  <strong className={styles.amount}>
                    {formatAmount(selectedRequest.amount, selectedRequest.currency)}
                  </strong>
                </div>
                <div className={styles.method}>
                  <span>Method</span>
                  <Badge label={depositRowMethodLabel(selectedRequest)} />
                </div>
              </section>

              {gatewayInfo ? (
                <DrawerSection
                  icon={<IconCreditCard size={17} stroke={strokeFor(17)} />}
                  title="Payment gateway"
                >
                  <DescriptionList items={gatewayItems} />
                </DrawerSection>
              ) : null}

              {cryptoSummary ? (
                <DrawerSection
                  icon={<IconCurrencyTether size={17} stroke={strokeFor(17)} />}
                  title="Crypto payment"
                >
                  <DescriptionList items={cryptoItems} />
                </DrawerSection>
              ) : null}

              <DrawerSection
                icon={<IconReceipt size={17} stroke={strokeFor(17)} />}
                title="Transaction details"
              >
                <DescriptionList items={transactionItems} />
              </DrawerSection>

              {selectedRequest.note ? (
                <aside className={styles.note} aria-label="Request note">
                  <IconNote size={17} stroke={strokeFor(17)} aria-hidden="true" />
                  <div>
                    <strong>Note</strong>
                    <p>{selectedRequest.note}</p>
                  </div>
                </aside>
              ) : null}

              {/* The screenshot is read when the drawer shows it (the list says only whether there is one); keyed by
                  the request, so the next request reads its own. */}
              {hasDepositProof(selectedRequest) ? (
                <DrawerSection
                  icon={<IconPhoto size={17} stroke={strokeFor(17)} />}
                  title="Payment proof"
                >
                  <DepositRequestsProofPreview key={selectedRequest.id} requestId={selectedRequest.id} />
                </DrawerSection>
              ) : null}

              {isPending ? (
                <div className={styles.remarkGrid}>
                  <DrawerSection
                    icon={<IconPencil size={17} stroke={strokeFor(17)} />}
                    title="Approval remark"
                  >
                    <Textarea
                      ref={approveNoteRef}
                      label="Remark"
                      help="Required for approval"
                      required
                      rows={2}
                      placeholder="Enter remark (required for approval)..."
                      value={approveNote}
                      onChange={setApproveNote}
                    />
                  </DrawerSection>

                  <DrawerSection
                    icon={<IconMessage size={17} stroke={strokeFor(17)} />}
                    title="Rejection note"
                  >
                    <Textarea
                      label="Rejection note"
                      help="Optional - Add a note if rejecting"
                      rows={2}
                      placeholder="Enter reason for rejection (optional)..."
                      value={rejectNote}
                      onChange={setRejectNote}
                    />
                  </DrawerSection>
                </div>
              ) : null}
            </div>
          ) : null}
        </Drawer>
    </Page>
  )
}
