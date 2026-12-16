import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useApolloClient } from '@apollo/client'
import { IconLayoutGrid, IconRefresh, IconTable } from '@tabler/icons-react'
import { useWorliFilters } from '@/state/matkaWorli'
import { SELECT_WHITELABEL_HINT, SELECT_WHITELABEL_TITLE, useNeedsWhitelabelSelection } from '../whitelabelScope'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Notice } from '@/ui/components/Notice'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { Card } from '@/ui/components/Card'
import { FilterBar } from '@/ui/components/FilterBar'
import { MenuItem, MenuSeparator } from '@/ui/components/Menu'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { SearchField } from '@/ui/components/SearchField'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { Tabs, type TabItem } from '@/ui/components/Tabs'
import { strokeFor } from '@/ui/components/icons'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { FiltersBar, WorliDateFilter } from './components/FiltersBar'
import { RunningMarketsTable } from './components/RunningMarketsTable'
import { RunningMarketCards } from './components/RunningMarketCards'
import { WORLI_INSTANCES, WORLI_INSTANCE_UPDATED } from './gql'
import {
  PAGE_TITLE,
  QUICK_FILTERS,
  activeFilterCount,
  applyQuickFilter,
  isQuickFilter,
  loadErrorText,
  marketStats,
  sessionsLine,
  toggleQuickFilter,
  type QuickFilter,
  type WorliInstance,
  type WorliInstanceUpdatedData,
  type WorliInstancesData,
} from './runningMarketsModel'
import styles from './RunningMarketsPage.module.css'

type ViewMode = 'table' | 'cards'

/* The legacy icon-only segments, named by their tooltips. The legacy control was antd Segmented (native
   radios: one tab stop, arrows move the choice), and it switches the card body between the table and the
   tiles, so it is the kit Tabs (one tab stop, Arrow/Home/End) with the card body as its tab panel. */
const VIEW_TABS_ID = 'worli-view'
const VIEW_TABS: readonly TabItem<ViewMode>[] = [
  { value: 'table', label: 'Table view', icon: <IconTable size={15} stroke={strokeFor(15)} /> },
  { value: 'cards', label: 'Card view', icon: <IconLayoutGrid size={15} stroke={strokeFor(15)} /> },
]

export default function RunningMarketsPage() {
  return (
    <RBACGuard required={[{ domain: 'matka.worli', actions: ['view'] }]}>
      <RunningMarketsPageContent />
    </RBACGuard>
  )
}

function RunningMarketsPageContent() {
  const navigate = useNavigate()
  const client = useApolloClient()
  const pageEyebrow = usePageEyebrow()
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()
  const { date, marketId, status, search, hasResult, sort, setSearch, setStatus, setHasResult } = useWorliFilters()
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [viewMode, setViewMode] = useState<ViewMode>('table')
  const [quickFilter, setQuickFilter] = useState<QuickFilter | null>(null)
  // Core mode has no whitelabel to list sessions for; the server refuses, so nothing is asked or polled.
  const needsWhitelabel = useNeedsWhitelabelSelection()
  const { data, refetch, loading, error } = useQuery<WorliInstancesData>(WORLI_INSTANCES, { variables: { date, marketId, status, search, hasResult, page: 1, limit: 50, sort }, fetchPolicy: 'cache-and-network', pollInterval: autoRefresh && !needsWhitelabel ? 5000 : 0, skip: needsWhitelabel })
  const [rows, setRows] = useState<WorliInstance[]>([])
  const subsRef = useRef<Record<string, boolean>>({})

  useEffect(() => {
  const items = data?.worliRunningInstances?.items || []
    setRows(items)
  }, [data])

  // Subscribe and merge updates (imperative to avoid hooks-in-loop)
  useEffect(() => {
    const activeSubs: Array<{ id: string; unsubscribe: () => void }> = []
    for (const row of rows) {
      const id = row.id
      if (subsRef.current[id]) continue
      subsRef.current[id] = true
      const obs = client.subscribe<WorliInstanceUpdatedData>({ query: WORLI_INSTANCE_UPDATED, variables: { id } })
      const sub = obs.subscribe({
        next: ({ data: payload }) => {
          const updated = payload?.worliInstanceUpdated
          if (!updated) return
          // An operator action's payload carries no market name; keep the row's.
          setRows((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated, marketName: updated.marketName ?? r.marketName } : r)))
        },
        error: () => {},
      })
      activeSubs.push({ id, unsubscribe: () => sub.unsubscribe() })
    }
    return () => {
      activeSubs.forEach(s => s.unsubscribe())
    }
  }, [rows, client])

  // Client-side quick filters and search are already server-backed for search; here, apply quick-only filters
  const filteredRows = useMemo(() => applyQuickFilter(rows, quickFilter, Date.now()), [rows, quickFilter])

  // Stats
  const stats = useMemo(() => marketStats(filteredRows), [filteredRows])

  const filterCount = activeFilterCount({ search, status, hasResult, quickFilter })

  /* Clear all empties every filter the count counts (search, statuses, Has result, the quick filter). The
     date and the sort are not counted and stay. */
  const clearAll = () => {
    setSearch('')
    setStatus([])
    setHasResult(undefined)
    setQuickFilter(null)
  }

  const loadError = error ? loadErrorText(error.message) : null

  const handleRowClick = (id: string) => navigate(`/matka/worli/${id}`)
  if (needsWhitelabel) {
    return (
      <Page maxWidth="wide">
        <PageHeader title={PAGE_TITLE} sub={pageEyebrow ?? undefined} />
        <Notice tone="info" title={SELECT_WHITELABEL_TITLE}>{SELECT_WHITELABEL_HINT}</Notice>
      </Page>
    )
  }
  return (
    <Page maxWidth="wide">
      <PageHeader
        title={PAGE_TITLE}
        sub={sessionsLine(pageEyebrow, filteredRows.length)}
        menu={(
          <>
            <MenuItem icon={<IconRefresh size={15} stroke={strokeFor(15)} />} onSelect={() => void refetch()}>Refresh data</MenuItem>
            <MenuSeparator />
            <MenuItem type="checkbox" checked={autoRefresh} onSelect={() => setAutoRefresh((on) => !on)}>Auto-refresh (every 5s)</MenuItem>
          </>
        )}
      />

      <div className={styles.content}>
        {/* Over the quick-filtered sessions, as before. */}
        <StatStrip label="Market statistics">
          <Stat variant="bare" label="Open" value={stats.openInstances} />
          <Stat variant="bare" label="Markets" value={stats.totalInstances.toLocaleString()} />
          <Stat variant="bare" label="Exposure" value={formatAmount(convertFromWhitelabelCurrency(stats.totalExposure / 100))} />
          <Stat variant="bare" label="Bets" value={stats.totalBets.toLocaleString()} />
        </StatStrip>

        <Card className={styles.marketsCard} body="table">
          <div className={styles.cardHead}>
            {/* The quick filters: picking the active one turns it off again, as the legacy tags did. */}
            <div className={styles.quickScroller}>
              <SegmentedControl<QuickFilter | ''>
                label="Quick filters"
                size="sm"
                className={styles.quickControl}
                value={quickFilter ?? ''}
                options={QUICK_FILTERS}
                onChange={(value) => {
                  if (isQuickFilter(value)) setQuickFilter(toggleQuickFilter(quickFilter, value))
                }}
              />
            </div>
            <Tabs
              className={styles.viewTabs}
              label="View"
              idPrefix={VIEW_TABS_ID}
              variant="segmented"
              size="sm"
              value={viewMode}
              items={VIEW_TABS}
              onChange={setViewMode}
            />
            <FilterBar
              className={styles.filterBar}
              label="Filters"
              activeCount={filterCount}
              onClearAll={clearAll}
              search={(
                <SearchField
                  label="Search markets"
                  hideLabel
                  placeholder="Search markets"
                  size="sm"
                  value={search || ''}
                  onChange={setSearch}
                />
              )}
            >
              <WorliDateFilter />
              <FiltersBar />
            </FilterBar>
          </div>
          <div
            className={viewMode === 'cards' ? styles.cardsPanel : undefined}
            role="tabpanel"
            id={tabPanelId(VIEW_TABS_ID, viewMode)}
            aria-labelledby={tabId(VIEW_TABS_ID, viewMode)}
          >
            {viewMode === 'table' ? (
              <RunningMarketsTable
                items={filteredRows}
                loading={loading}
                error={loadError}
                onRetry={() => void refetch()}
                onView={handleRowClick}
              />
            ) : (
              <RunningMarketCards
                items={filteredRows}
                loading={loading}
                error={loadError}
                onRetry={() => void refetch()}
                onView={handleRowClick}
              />
            )}
          </div>
        </Card>
      </div>
    </Page>
  )
}

