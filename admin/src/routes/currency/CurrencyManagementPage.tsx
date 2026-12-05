import { useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { useQuery } from '@apollo/client'
import {
  IconAlertCircle,
  IconCalculator,
  IconCoins,
  IconPlus,
  IconSettings,
} from '@tabler/icons-react'
import { useCurrencyActions } from '@/shared/core/useCurrency'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { CurrencyTable } from '@/modules/currency/components/CurrencyTable'
import { CurrencyForm } from '@/modules/currency/components/CurrencyForm'
import { CurrencyConverter } from '@/modules/currency/components/CurrencyConverter'
import { StatsCards } from './components/StatsCards'
import { FiltersBar } from './components/FiltersBar'
import type { Currency, CreateCurrencyInput, UpdateCurrencyInput } from '@/shared/types/currency'
import { notify } from '@/shared/services/notification'
import { useTableExport } from '@/shared/hooks/useTableExport'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { Button } from '@/ui/components/Button'
import { Card } from '@/ui/components/Card'
import { Dialog } from '@/ui/components/Dialog'
import { strokeFor } from '@/ui/components/icons'
import { Grid } from '@/ui/components/LayoutPrimitives'
import { MenuItem } from '@/ui/components/Menu'
import { Notice } from '@/ui/components/Notice'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Pagination } from '@/ui/components/Pagination'
import { Select } from '@/ui/components/Select'
import { Stat } from '@/ui/components/Stat'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { Tabs, type TabItem } from '@/ui/components/Tabs'
import {
  CURRENCY_EXPORT_COLUMNS,
  CURRENCY_VIEWS,
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  activeCurrenciesOf,
  clampPage,
  currencyLine,
  currencyStatusTabs,
  defaultCurrencyOptions,
  defaultCurrencySymbol,
  exportTitle,
  filterCurrencies,
  inactiveCurrenciesOf,
  pageSlice,
  readDefaultCurrency,
  storeDefaultCurrency,
  type CurrencyStatusFilter,
  type CurrencyView,
} from './currencyManagementModel'
import { ALL_CURRENCIES } from './currencyQueries'
import styles from './CurrencyManagementPage.module.css'

const PAGE_TITLE = 'Currency Management'
const VIEWS_ID = 'currency-management'
const STATUS_TABS_ID = 'currency-status'
/* The tabs need a non-empty value for their ids; '' (every status) is the "all" tab. */
const ALL_TAB = 'all'

const rangeSummary = ({ range, total }: { range: string; total: number }) => `${range} of ${total.toLocaleString()}`
const VIEW_ICON_SIZE = 15

const VIEW_ICONS: Record<CurrencyView, ReactElement> = {
  currencies: <IconCoins size={VIEW_ICON_SIZE} stroke={strokeFor(VIEW_ICON_SIZE)} />,
  converter: <IconCalculator size={VIEW_ICON_SIZE} stroke={strokeFor(VIEW_ICON_SIZE)} />,
  settings: <IconSettings size={VIEW_ICON_SIZE} stroke={strokeFor(VIEW_ICON_SIZE)} />,
}

const VIEW_ITEMS: TabItem<CurrencyView>[] = CURRENCY_VIEWS.map((view) => ({
  value: view.value,
  label: view.label,
  icon: VIEW_ICONS[view.value],
}))

export default function CurrencyManagementPageWrapper() {
  return (
    <RBACGuard required={[{ domain: 'currency.list', actions: ['view'] }]}>
      <CurrencyManagementPageContent />
    </RBACGuard>
  )
}

/** The default display currency: the stored choice and the two legacy read-outs. */
function CurrencySettings({
  defaultCurrency,
  activeCurrencies,
  onChange,
}: {
  defaultCurrency: string
  activeCurrencies: Currency[]
  onChange: (currencyCode: string) => void
}) {
  const defaultTitleId = useId()
  const currentTitleId = useId()
  const symbol = defaultCurrencySymbol(activeCurrencies, defaultCurrency)

  return (
    <Card title="Currency Settings">
      <div className={styles.settings}>
        <section className={styles.settingSection} aria-labelledby={defaultTitleId}>
          <h3 id={defaultTitleId} className={styles.settingTitle}>Default Display Currency</h3>
          <p className={styles.settingText}>
            This currency will be used to display all financial data across the admin panel.
            When switching whitelabels, data will be converted from the whitelabel&apos;s base currency to this
            default currency.
          </p>
          <Select
            label="Default Display Currency"
            hideLabel
            value={defaultCurrency}
            onChange={onChange}
            placeholder="Select default currency"
            options={defaultCurrencyOptions(activeCurrencies, defaultCurrency)}
            className={styles.defaultSelect}
          />
        </section>

        <section className={styles.settingSection} aria-labelledby={currentTitleId}>
          <h3 id={currentTitleId} className={styles.settingTitle}>Current Settings</h3>
          <Grid cols={{ base: 1, md: 2 }} gap={12}>
            <div className={styles.settingTile}>
              <Stat
                variant="bare"
                label="Default Currency"
                value={symbol ? `${symbol} ${defaultCurrency}` : defaultCurrency}
              />
            </div>
            <div className={styles.settingTile}>
              <Stat
                variant="bare"
                label="Active Currencies"
                value={(
                  <>
                    {activeCurrencies.length}{' '}
                    <span className={styles.statSuffix}>currencies</span>
                  </>
                )}
              />
            </div>
          </Grid>
        </section>
      </div>
    </Card>
  )
}

function CurrencyManagementPageContent() {
  const pageEyebrow = usePageEyebrow()
  const { data, loading, error, refetch } = useQuery(ALL_CURRENCIES, { errorPolicy: 'all' })
  const { createCurrency, updateCurrency, loading: actionLoading } = useCurrencyActions()
  // Viewing is enough to open the page; each change needs its own permission, and the server refuses it
  // without one, so a read-only admin is not offered controls that can only end in "Forbidden".
  const permissions = useAuthStore((state) => state.permissions) ?? []
  const canCreate = hasPermissionWithNested(permissions, 'currency.list', 'create')
  const canUpdate = hasPermissionWithNested(permissions, 'currency.list', 'update')
  const canDelete = hasPermissionWithNested(permissions, 'currency.list', 'delete')

  const [showForm, setShowForm] = useState(false)
  const [editingCurrency, setEditingCurrency] = useState<Currency | undefined>()
  const [activeTab, setActiveTab] = useState<CurrencyView>('currencies')
  // The stored default is read before the first paint (the legacy effect showed INR for one render).
  const [defaultCurrency, setDefaultCurrency] = useState<string>(() => readDefaultCurrency())
  // The dialog's first focus: the code on create, the name on edit.
  const firstFieldRef = useRef<HTMLInputElement>(null)

  // Filter states
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<CurrencyStatusFilter>('')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  const currencies: Currency[] = data?.currencies || []
  const activeCurrencies = activeCurrenciesOf(currencies)
  const inactiveCurrencies = inactiveCurrenciesOf(currencies)

  // Filter currencies based on search and status
  const filteredCurrencies = filterCurrencies(currencies, query, status)
  const listed = Boolean(data?.currencies)
  const statusTab = status || ALL_TAB
  const statusItems: TabItem<string>[] = currencyStatusTabs(
    listed ? currencies.length : undefined,
    listed ? activeCurrencies.length : undefined,
    listed ? inactiveCurrencies.length : undefined,
  ).map((tab) => ({ ...tab, value: tab.value || ALL_TAB }))

  // Pagination (a page left past the end by a filter shows the last page)
  const shownPage = clampPage(currentPage, filteredCurrencies.length, pageSize)
  const paginatedCurrencies = pageSlice(filteredCurrencies, shownPage, pageSize)

  // Export Excel exports the rows on the page, as before. It sits in the toolbar menu, so Add Currency stays
  // the one ink button.
  const { exporting, handleExport } = useTableExport({
    data: paginatedCurrencies,
    columns: CURRENCY_EXPORT_COLUMNS,
    filename: 'Currencies',
    sheetName: 'Currencies',
    title: exportTitle(paginatedCurrencies.length),
  })

  // The server's answer, success or refusal, is toasted once by the Apollo notification link; the page
  // toasting it again showed every result twice. Only a request that fails outright is reported here.
  const handleCreateCurrency = async (input: CreateCurrencyInput) => {
    const close = notify.loading('Creating currency...')
    try {
      const result = await createCurrency(input)
      if (result.data?.createCurrency?.success) {
        setShowForm(false)
        await refetch() // Refresh the data
      }
    } catch {
      notify.error('Failed to create currency')
    } finally {
      if (close) close()
    }
  }

  const handleUpdateCurrency = async (input: UpdateCurrencyInput) => {
    const close = notify.loading('Updating currency...')
    try {
      const result = await updateCurrency(input)
      if (result.data?.updateCurrency?.success) {
        // The dialog closes on a saved edit (legacy cleared only the record, so the open dialog turned
        // into "Create New Currency" holding the edited values).
        setShowForm(false)
        setEditingCurrency(undefined)
        await refetch() // Refresh the data
      }
    } catch {
      notify.error('Failed to update currency')
    } finally {
      if (close) close()
    }
  }

  // Returned, so the form stays busy until the save settles.
  const handleFormSubmit = (values: CreateCurrencyInput | UpdateCurrencyInput) => {
    if (editingCurrency) {
      return handleUpdateCurrency(values as UpdateCurrencyInput)
    }
    return handleCreateCurrency(values as CreateCurrencyInput)
  }

  const handleEditCurrency = (currency: Currency) => {
    setEditingCurrency(currency)
    setShowForm(true)
  }

  const handleCancelForm = () => {
    setShowForm(false)
    setEditingCurrency(undefined)
  }

  // Exchange rates tab removed per requirement; all related handlers deleted

  const handleRefresh = () => {
    void refetch()
  }

  const handleSetDefaultCurrency = (currencyCode: string) => {
    setDefaultCurrency(currencyCode)
    if (storeDefaultCurrency(currencyCode)) {
      notify.success(`Default display currency set to ${currencyCode}`)
    }
  }

  // The legacy view switch and its panel. As before, only the converter and settings views draw it, and
  // nothing opens either view: the legacy CurrencyTable ignored its mainActiveTab / onMainTabChange props,
  // so the currencies view never had a switch. Both views stay unreachable until the owner decides whether
  // to expose them (record, owner question a); drawing this switch on the currencies view would do that.
  const renderSwitchedView = (body: ReactNode) => (
    <>
      <Tabs
        value={activeTab}
        items={VIEW_ITEMS}
        onChange={setActiveTab}
        label="Currency views"
        idPrefix={VIEWS_ID}
        className={styles.tabs}
      />
      <div
        className={styles.panel}
        role="tabpanel"
        id={tabPanelId(VIEWS_ID, activeTab)}
        aria-labelledby={tabId(VIEWS_ID, activeTab)}
      >
        {body}
      </div>
    </>
  )

  const renderContent = () => {
    switch (activeTab) {
      // The only reachable view: no view switch, as before.
      case 'currencies':
        return (
          <div className={styles.panel}>
            <div className={styles.listHead}>
              <Tabs
                variant="segmented"
                size="sm"
                label="Currency status"
                idPrefix={STATUS_TABS_ID}
                value={statusTab}
                items={statusItems}
                onChange={(tab) => setStatus(tab === ALL_TAB ? '' : (tab as CurrencyStatusFilter))}
                className={styles.statusTabs}
              />
              <div className={styles.filterSlot}>
                <FiltersBar
                  query={query}
                  onChangeQuery={setQuery}
                  onClearAll={() => {
                    setQuery('')
                    setStatus('')
                    setCurrentPage(1)
                  }}
                />
              </div>
            </div>
            <div
              className={styles.panel}
              role="tabpanel"
              id={tabPanelId(STATUS_TABS_ID, statusTab)}
              aria-labelledby={tabId(STATUS_TABS_ID, statusTab)}
            >
            <CurrencyTable
              currencies={paginatedCurrencies}
              loading={loading}
              canUpdate={canUpdate}
              canDelete={canDelete}
              onEdit={handleEditCurrency}
              footer={!loading && filteredCurrencies.length > 0 ? (
                <Pagination
                  current={shownPage}
                  pageSize={pageSize}
                  total={filteredCurrencies.length}
                  onChange={setCurrentPage}
                  onPageSizeChange={setPageSize}
                  itemName="currencies"
                  formatSummary={rangeSummary}
                  pageSizeOptions={PAGE_SIZE_OPTIONS}
                  variant="embedded"
                />
              ) : null}
            />
            </div>
          </div>
        )
      case 'converter':
        return renderSwitchedView(
          <Card title="Currency Converter">
            <CurrencyConverter currencies={activeCurrencies} />
          </Card>,
        )
      case 'settings':
        return renderSwitchedView(
          <CurrencySettings
            defaultCurrency={defaultCurrency}
            activeCurrencies={activeCurrencies}
            onChange={handleSetDefaultCurrency}
          />,
        )
      default:
        return null
    }
  }

  // Show error state
  if (error) {
    return (
      <Page maxWidth="wide">
        <PageHeader title={PAGE_TITLE} sub={currencyLine(pageEyebrow, undefined)} />
        <Notice
          tone="error"
          live="assertive"
          icon={<IconAlertCircle size={18} stroke={strokeFor(18)} />}
          title="Error Loading Currencies"
          action={(
            <Button size="sm" variant="danger" onClick={handleRefresh}>
              Retry
            </Button>
          )}
        >
          {error.message || 'Failed to load currency data. Please try again.'}
        </Notice>
      </Page>
    )
  }

  return (
    <Page maxWidth="wide">
      <PageHeader
        title={PAGE_TITLE}
        sub={currencyLine(pageEyebrow, listed ? currencies.length : undefined)}
        menu={(
          <MenuItem
            disabled={!paginatedCurrencies.length || loading || exporting}
            onSelect={() => void handleExport()}
          >
            Export Excel
          </MenuItem>
        )}
        // "Bulk Actions" stood here with no action behind it; it is gone until there are bulk actions.
        actions={canCreate ? (
          <Button
            variant="primary"
            icon={<IconPlus size={16} stroke={strokeFor(16)} />}
            onClick={() => {
              setActiveTab('currencies')
              setEditingCurrency(undefined)
              setShowForm(true)
            }}
          >
            Add Currency
          </Button>
        ) : undefined}
      />

      <div className={styles.content}>
        <StatsCards
          currencies={currencies}
          activeCurrencies={activeCurrencies}
          inactiveCurrencies={inactiveCurrencies}
          loading={loading}
        />

        {renderContent()}
      </div>

      {/* Create / Edit Currency dialog. Closed, it renders nothing, so the form mounts with its record. */}
      <Dialog
        title={editingCurrency ? 'Edit Currency' : 'Create New Currency'}
        open={showForm}
        onOpenChange={(open) => {
          if (!open) handleCancelForm()
        }}
        size="md"
        initialFocus={firstFieldRef}
      >
        <CurrencyForm
          key={editingCurrency?.code ?? 'new'}
          currency={editingCurrency}
          onSubmit={handleFormSubmit}
          onCancel={handleCancelForm}
          loading={actionLoading.create || actionLoading.update}
          inModal
          firstFieldRef={firstFieldRef}
        />
      </Dialog>
    </Page>
  )
}
