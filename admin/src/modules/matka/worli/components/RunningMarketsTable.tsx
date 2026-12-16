import { useMemo, useState } from 'react'
import { IconCalendarX, IconEye } from '@tabler/icons-react'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { Meter } from '@/ui/components/Meter'
import { StatusPill } from '@/ui/components/StatusPill'
import { Tooltip } from '@/ui/components/Tooltip'
import { strokeFor } from '@/ui/components/icons'
import {
  DEFAULT_MARKET_PAGE_SIZE,
  MARKET_PAGE_SIZES,
  clampPage,
  exposureHealth,
  groupMarketRows,
  marketRowFigures,
  pageRows,
  sessionTone,
  statusLabel,
  volumeLabel,
  type MarketRow,
  type MarketRowFigures,
  type WorliInstance,
} from '../runningMarketsModel'
import styles from '../RunningMarketsPage.module.css'

interface MarketTableRow {
  row: MarketRow
  figures: MarketRowFigures
}

export interface RunningMarketsTableProps {
  items: WorliInstance[]
  loading?: boolean
  /** Why the markets could not be loaded; the table shows it with Retry. */
  error?: string | null
  onRetry?: () => void
  onView: (id: string) => void
}

/* The table view: one row per market and day with its OPEN and CLOSE sessions merged, paged on the client
   (25 a page, 10/25/50/100), as before. The exposure bands are the legacy ones. */
export function RunningMarketsTable({ items, loading, error, onRetry, onView }: RunningMarketsTableProps) {
  const { formatDate, formatTime } = useFormatDate()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_MARKET_PAGE_SIZE)
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()

  // Group by marketId + runDate and merge OPEN/CLOSE into single row
  const groupedRows = useMemo(() => groupMarketRows(items), [items])
  const total = groupedRows.length
  // A page left past the end by a shorter result shows the last page.
  const current = clampPage(page, total, pageSize)
  const rows = useMemo<MarketTableRow[]>(
    () => pageRows(groupedRows, current, pageSize).map((row) => ({ row, figures: marketRowFigures(row) })),
    [groupedRows, current, pageSize],
  )

  const money = (value: number) => formatAmount(convertFromWhitelabelCurrency(value))
  const view = (figures: MarketRowFigures) => {
    if (figures.viewId) onView(figures.viewId)
  }

  /* On the page grammar: one primary and at most one secondary line a cell, sentence-case words, the name in
     ink. Every figure the legacy row showed is still here; the row (and the name) opens the session. */
  const columns: DataTableColumn<MarketTableRow>[] = [
    {
      key: 'market',
      header: 'Market',
      cell: ({ row, figures }) => {
        const name = row.marketName || row.marketId
        return (
          <div className={styles.cellStack}>
            <span className={styles.marketLine}>
              {figures.isLive ? <span className={styles.liveDot} role="img" aria-label="Live" /> : null}
              <button
                type="button"
                className={styles.marketName}
                title={name}
                onClick={() => view(figures)}
              >
                {name}
              </button>
            </span>
            <span className={styles.tagRow}>
              <StatusPill tone="info">Worli</StatusPill>
              {figures.isPaused ? <StatusPill tone="neg">Paused</StatusPill> : null}
            </span>
          </div>
        )
      },
    },
    {
      key: 'date',
      header: 'Date',
      cell: ({ row }) => (
        <span className={styles.nowrap}>{row.runDate ? formatDate(row.runDate, 'dd MMM yyyy') : '—'}</span>
      ),
    },
    {
      key: 'times',
      header: 'Session times',
      cell: ({ row }) => (
        <div className={styles.cellStack}>
          <span className={styles.nowrap}>
            Open <span className={styles.num}>{row.open?.scheduledOpenAt ? formatTime(row.open.scheduledOpenAt, 'HH:mm') : '--'}</span>
          </span>
          <span className={styles.secondary}>
            Close <span className={styles.num}>{row.close?.scheduledOpenAt ? formatTime(row.close.scheduledOpenAt, 'HH:mm') : '--'}</span>
          </span>
        </div>
      ),
    },
    {
      key: 'bets',
      header: 'Bets (open / close)',
      align: 'right',
      cell: ({ figures }) => (
        <div className={styles.cellStackEnd}>
          <span className={styles.num}>{figures.openBets} / {figures.closeBets}</span>
          <span className={styles.secondary}>{money(figures.openStake)} / {money(figures.closeStake)}</span>
        </div>
      ),
    },
    {
      key: 'stakes',
      header: 'Total stakes',
      align: 'right',
      cell: ({ figures }) => (
        <div className={styles.cellStackEnd}>
          <span className={styles.num}>{money(figures.totalStake)}</span>
          <span className={styles.secondary}>{figures.totalBets} bets total · {volumeLabel(figures.totalStake)}</span>
        </div>
      ),
    },
    {
      key: 'exposure',
      header: 'Exposure risk',
      align: 'right',
      cell: ({ figures }) => {
        const health = exposureHealth(figures.totalExposure)
        return (
          <Tooltip
            content={(
              <span className={styles.tooltipLines}>
                <strong>Exposure health: {health.text}</strong>
                <span>Total: {money(figures.totalExposure)}</span>
                <span>Open: {money(figures.openExposure)}</span>
                <span>Close: {money(figures.closeExposure)}</span>
              </span>
            )}
          >
            {/* Focusable so the breakdown is reachable from the keyboard, as the kit Stat's tooltip is. */}
            <span className={styles.exposureCell} tabIndex={0}>
              <span className={styles.num}>{money(figures.totalExposure)}</span>
              <Meter className={styles.exposureMeter} value={health.percent} tone={health.tone} />
            </span>
          </Tooltip>
        )
      },
    },
    {
      key: 'status',
      header: 'Status',
      cell: ({ figures }) => (
        <div className={styles.cellStack}>
          <StatusPill tone={sessionTone(figures.openStatus)}>{`O: ${statusLabel(figures.openStatus)}`}</StatusPill>
          <StatusPill tone={sessionTone(figures.closeStatus)}>{`C: ${statusLabel(figures.closeStatus)}`}</StatusPill>
        </div>
      ),
    },
  ]

  return (
    <DataTable
      label="Worli markets"
      columns={columns}
      onRowActivate={({ figures }) => view(figures)}
      rowActions={({ figures }) => ({
        primary: (
          <IconButton
            label="View Details"
            icon={<IconEye size={16} stroke={strokeFor(16)} />}
            disabled={!figures.viewId}
            onClick={() => view(figures)}
          />
        ),
      })}
      rows={rows}
      rowKey={({ row }) => row.key}
      state={error ? 'error' : loading ? 'loading' : 'ready'}
      error={error ?? undefined}
      onRetry={onRetry}
      empty={(
        <EmptyState inset="none" title="No markets found" icon={<IconCalendarX size={20} stroke={strokeFor(20)} />} />
      )}
      pagination={total > 0
        ? {
            current,
            pageSize,
            total,
            onChange: setPage,
            onPageSizeChange: (next) => {
              setPageSize(next)
              setPage(1)
            },
            itemName: 'markets',
            pageSizeOptions: MARKET_PAGE_SIZES,
            variant: 'embedded',
          }
        : false}
    />
  )
}

