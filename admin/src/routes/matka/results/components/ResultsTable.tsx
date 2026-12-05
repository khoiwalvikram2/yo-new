import { useMemo, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { IconArrowBackUp, IconCopy } from '@tabler/icons-react'
import dayjs from 'dayjs'
import { isToday as isTodayIST } from '@/shared/utils/date'
import relativeTime from 'dayjs/plugin/relativeTime'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { useRollbackMatkaResult } from '../../../../modules/matka/results'
import { useMatkas } from '../../../../modules/matka'
import { Card } from '@/ui/components/Card'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { StatusPill } from '@/ui/components/StatusPill'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { Tooltip } from '@/ui/components/Tooltip'
import { strokeFor } from '@/ui/components/icons'
import { toast } from '@/ui/components/toast'
import { RollbackModal } from './RollbackModal'
import {
  buildRollbackInput,
  isRecentDeclaration,
  matkaNameFor,
  matkaOptionsFrom,
  matkaResultStatus,
  matkaResultTypeLabel,
  pendingBetsCountLabel,
  rollbackActionLabel,
  statusFilterValue,
} from '../matkaResultsModel'
import type { MatkaResultFilters, MatkaResult } from '../../../../modules/matka/results'
import styles from '../MatkaResultsPage.module.css'

dayjs.extend(relativeTime)

interface ResultsTableProps {
  results: MatkaResult[]
  fetching: boolean
  filters: MatkaResultFilters
  onFiltersChange: (filters: MatkaResultFilters) => void
  onRefetch: () => void
  footer?: ReactNode
  /** The list failed and left nothing to show: the table says so, with Retry (onRefetch). */
  error?: string
  /** The card's head: the status tabs and the search with its filters. */
  head?: ReactNode
  /** The status tabs' id prefix, so the table is the chosen tab's panel. */
  tabsId?: string
}

/** Copies the market's id, as the cell's copy button did, and says how it went. */
function copyMatkaId(id: string) {
  const done = () => toast({ message: 'Matka ID copied to clipboard', tone: 'ok' })
  const failed = () => toast({ message: 'Failed to copy to clipboard', tone: 'error' })
  try {
    navigator.clipboard.writeText(id).then(done, failed)
  } catch {
    failed()
  }
}

export function ResultsTable({ results, fetching, filters, onRefetch, footer, error, head, tabsId }: ResultsTableProps) {
  const { formatDate, formatTime } = useFormatDate()
  const [rollbackModalOpen, setRollbackModalOpen] = useState(false)
  const [selectedResult, setSelectedResult] = useState<MatkaResult | null>(null)
  const [rollbackResult, { loading: rollingBack }] = useRollbackMatkaResult()
  const { data: matkasData } = useMatkas({ page: 1, limit: 1000 })
  const rollbackTriggerRef = useRef<HTMLElement | null>(null)

  const matkas = useMemo(() => matkaOptionsFrom(matkasData?.matkas?.items), [matkasData])

  const handleRollback = (result: MatkaResult) => {
    if (typeof HTMLElement !== 'undefined' && document.activeElement instanceof HTMLElement) {
      rollbackTriggerRef.current = document.activeElement
    }
    setSelectedResult(result)
    setRollbackModalOpen(true)
  }

  const handleRollbackConfirm = async (reason: string, tag?: string) => {
    if (!selectedResult) return

    try {
      const result = await rollbackResult({
        variables: {
          input: buildRollbackInput(selectedResult.id, reason, tag),
        },
        context: { uiToast: 'notification' },
      })

      if (result.data?.rollbackMatkaResult?.success) {
        setRollbackModalOpen(false)
        setSelectedResult(null)
        onRefetch()
      }
    } catch {
      // Error notifications are shown by the Apollo notification link, as before; the dialog stays open.
    }
  }

  // Built on every render, as the legacy rows were, so "declared within the last hour" stays current.
  const columns = buildColumns(Date.now())

  function buildColumns(now: number): DataTableColumn<MatkaResult>[] {
    return [
      {
        key: 'market',
        header: 'Market',
        cell: (result) => {
          const matkaName = matkaNameFor(result, matkas)
          const pendingBets = result.pendingBetsCount || 0
          return (
            <div className={styles.stack}>
              <span className={styles.marketName} title={matkaName}>{matkaName}</span>
              {pendingBets > 0 ? <span className={styles.pendingLine}>{pendingBetsCountLabel(pendingBets)} pending</span> : null}
            </div>
          )
        },
      },
      {
        key: 'date',
        header: 'Date',
        cell: (result) => (
          <div className={styles.stack}>
            <span className={styles.primaryLine}>{result.date}</span>
            <span className={styles.secondary}>
              {isTodayIST(result.date) ? 'Today' : result.date ? formatDate(result.date, 'EEE') : '—'}
            </span>
          </div>
        ),
      },
      {
        key: 'type',
        header: 'Type',
        cell: (result) => <span className={styles.primaryLine}>{matkaResultTypeLabel(result.type)}</span>,
      },
      {
        key: 'result',
        header: 'Result',
        cell: (result) => (
          <span className={clsx(styles.resultValue, result.type === 'open' && styles.resultOpen)}>
            {result.result}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        cell: (result) => {
          const status = matkaResultStatus(result)
          return <StatusPill tone={status.tone}>{status.label}</StatusPill>
        },
      },
      {
        key: 'declaredBy',
        header: 'Declared by',
        cell: (result) => (
          <div className={styles.stack}>
            <span className={styles.primaryLine}>{result.declaredByName || result.declaredBy}</span>
            <span className={styles.secondary}>{dayjs(result.declaredAt).fromNow()}</span>
          </div>
        ),
      },
      {
        key: 'declaredAt',
        header: 'Declared at',
        cell: (result) => (
          <div className={styles.stack}>
            <span className={styles.primaryLine}>
              {result.declaredAt ? formatDate(result.declaredAt, 'MMM d, yyyy') : '—'}
            </span>
            <span className={styles.secondary}>
              {result.declaredAt ? formatTime(result.declaredAt, 'h:mm a') : '—'}
              {isRecentDeclaration(result.declaredAt, now) && !result.rolledBackAt ? (
                <span className={styles.recentDot} role="img" aria-label="Declared within the last hour" />
              ) : null}
            </span>
          </div>
        ),
      },
    ]
  }

  const tab = statusFilterValue(filters.rolledBack)

  return (
    <Card body="table">
      {head}
      <div
        role={tabsId ? 'tabpanel' : undefined}
        id={tabsId ? tabPanelId(tabsId, tab) : undefined}
        aria-labelledby={tabsId ? tabId(tabsId, tab) : undefined}
      >
      <DataTable
        columns={columns}
        rows={results}
        rowKey={(result) => result.id}
        label="Matka results"
        state={fetching ? 'loading' : error ? 'error' : 'ready'}
        error={error}
        // Called bare: a click event passed to Apollo's refetch would be merged into the variables.
        onRetry={() => onRefetch()}
        width="wide"
        rowActions={(result) => ({
          primary: !result.rolledBackAt ? (
            <Tooltip content="Rollback Result">
              <IconButton
                size="sm"
                className={styles.rollbackButton}
                label={rollbackActionLabel(result, matkaNameFor(result, matkas))}
                icon={<IconArrowBackUp size={15} stroke={strokeFor(15)} />}
                onClick={() => handleRollback(result)}
              />
            </Tooltip>
          ) : undefined,
          menu: [{
            key: 'copy',
            label: 'Copy Matka ID',
            icon: <IconCopy size={15} stroke={strokeFor(15)} />,
            onSelect: () => copyMatkaId(result.matkaId),
          }],
        })}
        empty={<EmptyState title="No results found" />}
      />
      </div>
      {footer}

      <RollbackModal
        open={rollbackModalOpen}
        onClose={() => {
          setRollbackModalOpen(false)
          setSelectedResult(null)
        }}
        onConfirm={handleRollbackConfirm}
        result={selectedResult}
        marketName={selectedResult ? matkaNameFor(selectedResult, matkas) : undefined}
        busy={rollingBack}
        restoreFocusTo={rollbackTriggerRef}
      />
    </Card>
  )
}
