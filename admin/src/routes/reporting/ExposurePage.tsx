import { useMemo, useState } from 'react'
import { gql, useQuery } from '@apollo/client'
import { IconRefresh } from '@tabler/icons-react'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { NoProductReport } from './components/NoProductReport'
import { useAuthStore } from '@/shared/core/authStore'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { Card } from '@/ui/components/Card'
import { DataTable, type DataTableColumn, type DataTableSort } from '@/ui/components/DataTable'
import { DateRangeField } from '@/ui/components/DateRangeField'
import { EmptyState } from '@/ui/components/EmptyState'
import { FilterBar } from '@/ui/components/FilterBar'
import { MenuItem } from '@/ui/components/Menu'
import { Notice } from '@/ui/components/Notice'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { SearchField } from '@/ui/components/SearchField'
import { SegmentedControl, type SegmentedOption } from '@/ui/components/SegmentedControl'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { Badge } from '@/ui/components/Badge'
import { strokeFor } from '@/ui/components/icons'
import {
  EXPOSURE_DATE_PRESETS,
  PAGE_SIZE_OPTIONS,
  calculateExposureMetrics,
  calculateTotalExposure,
  exposureDomainRows,
  exposureKpiSkips,
  exposureRangeDays,
  filterExposureRows,
  formatExposureChange,
  formatExposureSearchDate,
  getExposureDateRange,
  paginateExposureRows,
  sortExposurePage,
  visibleExposureDomains,
  type ExposureDataPoint,
  type ExposureDatePreset,
  type ExposureDomain,
} from './exposurePageModel'
import styles from './ExposurePage.module.css'

const EXPOSURE_QUERY = gql`
  query Exposure($range: String, $dateFrom: String, $dateTo: String) {
    exposure(range: $range, dateFrom: $dateFrom, dateTo: $dateTo) {
      dimension
      value
      date
    }
  }
`

const SPORTS_KPIS_QUERY = gql`
  query SportsKPIs($filter: SportsReportingFilter) {
    sportsKPIs(filter: $filter) {
      totalExposure
      totalStakes
      totalPayouts
      grossGamingRevenue
    }
  }
`

const MATKA_KPIS_QUERY = gql`
  query MatkaKPIs($filter: MatkaReportingFilter) {
    matkaKPIs(filter: $filter) {
      totalExposure
      totalStakes
      totalPayouts
      grossGamingRevenue
    }
  }
`

interface ExposureTableRow extends ExposureDataPoint {
  rowKey: string
}

const DOMAIN_LABELS: Record<ExposureDomain, string> = {
  all: 'All domains',
  sports: 'Sports',
  matka: 'Matka',
}

export default function ExposurePage() {
  // Exposure is sports and matka; with both off for the whitelabel there is nothing to show (owner 2026-12-10).
  const modulesOff = useModulesOff()
  const noProduct = modulesOff.includes('sports') && modulesOff.includes('matka')
  return (
    <RBACGuard required={[{ domain: 'reporting.exposure', actions: ['view'] }]} bypassForAgents>
      {noProduct ? <NoProductReport title="Exposure Report" /> : <ExposurePageContent />}
    </RBACGuard>
  )
}

function ExposurePageContent() {
  const initialRange = useMemo(() => getExposureDateRange('allTime'), [])
  const customSeed = useMemo(() => getExposureDateRange('custom'), [])
  const [dateFrom, setDateFrom] = useState(initialRange.dateFrom)
  const [dateTo, setDateTo] = useState(initialRange.dateTo)
  const [datePreset, setDatePreset] = useState<ExposureDatePreset>('allTime')
  const [selectedDomain, setSelectedDomain] = useState<ExposureDomain>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [sort, setSort] = useState<DataTableSort | null>(null)

  const pageEyebrow = usePageEyebrow()
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()
  const { formatDateTime } = useFormatDate()
  const agent = useAuthStore((state) => state.agent)
  const isAgent = useAuthStore((state) => state.isAgent())
  const rangeDays = exposureRangeDays(dateFrom, dateTo)

  const {
    data: exposureData,
    loading: exposureLoading,
    error: exposureError,
    refetch: refetchExposure,
  } = useQuery(EXPOSURE_QUERY, {
    variables: {
      range: rangeDays,
      dateFrom,
      dateTo,
    },
    errorPolicy: 'all',
    skip: false,
    fetchPolicy: 'network-only',
    notifyOnNetworkStatusChange: true,
  })

  // An agent asks only for the totals of its allowed domains: the API refuses the others (SCO-07).
  const modulesOff = useModulesOff()
  const { sportsSkipped, matkaSkipped } = exposureKpiSkips(selectedDomain, isAgent, agent?.allowedDomains, modulesOff)
  const {
    data: sportsKPIs,
    loading: sportsLoading,
    error: sportsError,
  } = useQuery(SPORTS_KPIS_QUERY, {
    variables: {
      filter: {
        dateFrom,
        dateTo,
        domain: selectedDomain === 'all' || selectedDomain === 'sports' ? undefined : null,
      },
    },
    skip: sportsSkipped,
    errorPolicy: 'all',
    fetchPolicy: 'network-only',
  })

  const {
    data: matkaKPIs,
    loading: matkaLoading,
    error: matkaError,
  } = useQuery(MATKA_KPIS_QUERY, {
    variables: {
      filter: {
        dateFrom,
        dateTo,
      },
    },
    skip: matkaSkipped,
    errorPolicy: 'all',
    fetchPolicy: 'network-only',
  })

  const exposureRows = useMemo<ExposureDataPoint[]>(
    () => exposureData?.exposure ?? [],
    [exposureData?.exposure],
  )
  const filteredExposureRows = useMemo(
    () => filterExposureRows(exposureRows, {
      domain: selectedDomain,
      search: searchQuery,
      formatDate: formatExposureSearchDate,
      formatAmount,
      convertAmount: convertFromWhitelabelCurrency,
    }),
    [
      convertFromWhitelabelCurrency,
      exposureRows,
      formatAmount,
      searchQuery,
      selectedDomain,
    ],
  )
  const paginatedExposureRows = useMemo(
    () => paginateExposureRows(filteredExposureRows, currentPage, pageSize),
    [currentPage, filteredExposureRows, pageSize],
  )
  const sortedExposureRows = useMemo(
    () => sortExposurePage(
      paginatedExposureRows,
      sort && (sort.key === 'date' || sort.key === 'value')
        ? { key: sort.key, dir: sort.dir }
        : null,
    ),
    [paginatedExposureRows, sort],
  )
  const tableRows = useMemo<ExposureTableRow[]>(
    () => sortedExposureRows.map((row, index) => ({
      ...row,
      rowKey: `${row.date}-${row.dimension}-${index}`,
    })),
    [sortedExposureRows],
  )

  // The cards describe the domain tab, as the table and the Total card do (F-REP-17).
  const domainRows = useMemo(() => exposureDomainRows(exposureRows, selectedDomain), [exposureRows, selectedDomain])
  const metrics = useMemo(() => calculateExposureMetrics(domainRows), [domainRows])
  const totalExposure = useMemo(
    () => calculateTotalExposure(
      selectedDomain,
      sportsKPIs?.sportsKPIs?.totalExposure ?? 0,
      matkaKPIs?.matkaKPIs?.totalExposure ?? 0,
      convertFromWhitelabelCurrency,
    ),
    [convertFromWhitelabelCurrency, matkaKPIs, selectedDomain, sportsKPIs],
  )

  const availableDomains = useMemo(
    () => visibleExposureDomains(
      isAgent,
      agent?.allowedDomains ?? ['sports', 'casino', 'matka'],
      modulesOff,
    ),
    [agent?.allowedDomains, isAgent, modulesOff],
  )
  const domainOptions = useMemo<SegmentedOption<ExposureDomain>[]>(
    () => availableDomains.map((domain) => ({ value: domain, label: DOMAIN_LABELS[domain] })),
    [availableDomains],
  )

  const columns = useMemo<DataTableColumn<ExposureTableRow>[]>(() => [
    {
      key: 'date',
      header: 'Date',
      minWidth: 190,
      sort: true,
      cell: (row) => (
        <time className={styles.dateCell} dateTime={row.date}>
          {formatDateTime(row.date, 'yyyy-MM-dd HH:mm')}
        </time>
      ),
    },
    {
      key: 'dimension',
      header: 'Domain',
      minWidth: 180,
      cell: (row) => (
        <span className={styles.dimensionCell} title={row.dimension}>
          <Badge label={row.dimension} />
        </span>
      ),
    },
    {
      key: 'value',
      header: 'Exposure',
      align: 'right',
      minWidth: 190,
      sort: true,
      cell: (row) => (
        <span className={styles.amountCell}>
          {formatAmount(convertFromWhitelabelCurrency(row.value))}
        </span>
      ),
    },
  ], [convertFromWhitelabelCurrency, formatAmount, formatDateTime])

  const isLoading = exposureLoading || sportsLoading || matkaLoading
  const activeFiltersCount = [
    searchQuery,
    selectedDomain !== 'all',
    datePreset !== 'allTime',
  ].filter(Boolean).length
  const kpiErrors = [
    sportsSkipped ? null : sportsError,
    matkaSkipped ? null : matkaError,
  ].filter(Boolean)

  const applyDatePreset = (preset: ExposureDatePreset) => {
    const range = getExposureDateRange(preset)
    setDateFrom(range.dateFrom)
    setDateTo(range.dateTo)
    setDatePreset(preset)
    setCurrentPage(1)
  }

  const clearFilters = () => {
    const range = getExposureDateRange('allTime')
    setSearchQuery('')
    setSelectedDomain('all')
    setDateFrom(range.dateFrom)
    setDateTo(range.dateTo)
    setDatePreset('allTime')
    setCurrentPage(1)
  }

  const recordsLabel = `${filteredExposureRows.length} ${filteredExposureRows.length === 1 ? 'record' : 'records'}`

  return (
    <Page maxWidth="wide">
      <PageHeader
        title="Exposure Report"
        sub={pageEyebrow ? `${pageEyebrow} · ${recordsLabel}` : recordsLabel}
        menu={(
          <MenuItem icon={<IconRefresh size={16} stroke={strokeFor(16)} />} onSelect={() => void refetchExposure()}>
            Refresh
          </MenuItem>
        )}
      />

      <div className={styles.content}>
        <StatStrip label="Exposure statistics">
          <Stat
            variant="bare"
            label="Total exposure"
            value={formatAmount(totalExposure)}
            note={`Change: ${formatExposureChange(metrics.exposureChange)}`}
          />
          <Stat
            variant="bare"
            label="Avg exposure"
            value={formatAmount(convertFromWhitelabelCurrency(metrics.avgExposure))}
            note={`${domainRows.length} records`}
          />
          <Stat
            variant="bare"
            label="Peak exposure"
            value={formatAmount(convertFromWhitelabelCurrency(metrics.maxExposure))}
            note={`Min: ${formatAmount(convertFromWhitelabelCurrency(metrics.minExposure))}`}
          />
          <Stat
            variant="bare"
            label="Records"
            value={domainRows.length.toLocaleString()}
            note={`${paginatedExposureRows.length} showing`}
          />
        </StatStrip>

        {kpiErrors.length > 0 ? (
          <Notice tone="warn" title="Some totals could not be loaded">
            Available exposure rows and totals are still shown. Try changing the domain or date range.
          </Notice>
        ) : null}

        {/* The page grammar: no repeated title (the count is the toolbar's second line); the search, the period and
            the domain switch sit in the card head. */}
        <Card className={styles.tableCard} body="table" aria-label="Exposure data">
          <div className={styles.cardHead}>
            <FilterBar
              activeCount={activeFiltersCount}
              onClearAll={clearFilters}
              label="Exposure filters"
              search={(
                <SearchField
                  label="Search exposure"
                  placeholder="Domain, date or amount"
                  size="sm"
                  value={searchQuery}
                  onChange={(value) => {
                    setSearchQuery(value)
                    setCurrentPage(1)
                  }}
                />
              )}
            >
              <DateRangeField
                label="Period"
                presets={EXPOSURE_DATE_PRESETS}
                appliedPreset={datePreset}
                appliedFrom={datePreset === 'custom' ? dateFrom : customSeed.dateFrom}
                appliedTo={datePreset === 'custom' ? dateTo : customSeed.dateTo}
                customValue="custom"
                onApply={(payload) => {
                  if (payload.kind === 'custom') {
                    setDateFrom(payload.from)
                    setDateTo(payload.to)
                    setDatePreset('custom')
                    setCurrentPage(1)
                    return
                  }
                  applyDatePreset(payload.preset as ExposureDatePreset)
                }}
                onReset={() => applyDatePreset('allTime')}
              />
            </FilterBar>

            <div className={styles.domainScroller}>
              <SegmentedControl
                className={styles.domainControl}
                label="Domain filter"
                value={selectedDomain}
                options={domainOptions}
                size="sm"
                onChange={(domain) => {
                  setSelectedDomain(domain)
                  setCurrentPage(1)
                }}
              />
            </div>
          </div>
          <DataTable
            label="Exposure data"
            rows={tableRows}
            rowKey={(row) => row.rowKey}
            columns={columns}
            width="default"
            state={exposureError ? 'error' : isLoading ? 'loading' : 'ready'}
            error={exposureError?.message ?? 'Unable to load exposure data.'}
            onRetry={() => void refetchExposure()}
            empty={(
              <EmptyState inset="none" title="No exposure data" />
            )}
            sort={sort}
            onSortChange={setSort}
            pagination={{
              current: currentPage,
              pageSize,
              total: filteredExposureRows.length,
              onChange: setCurrentPage,
              onPageSizeChange: setPageSize,
              itemName: 'records',
              pageSizeOptions: PAGE_SIZE_OPTIONS,
              formatSummary: ({ total }) => `Total ${total} records`,
              variant: 'embedded',
            }}
          />
        </Card>
      </div>
    </Page>
  )
}
