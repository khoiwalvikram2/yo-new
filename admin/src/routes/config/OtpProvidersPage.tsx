import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@apollo/client'
import {
  IconBell,
  IconBrandAws,
  IconBrandTwilio,
  IconCheck,
  IconDownload,
  IconInbox,
  IconMessage,
  IconPencil,
  IconPlus,
  IconRefresh,
  IconShieldHalf,
  IconStarFilled,
} from '@tabler/icons-react'
import clsx from 'clsx'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { OTP_PROVIDERS, UPSERT_OTP_PROVIDER } from '@/lib/graphql/otp'
import { useTableExport } from '@/shared/hooks/useTableExport'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { Button } from '@/ui/components/Button'
import { Card } from '@/ui/components/Card'
import { CopyButton } from '@/ui/components/CopyButton'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { MenuItem, MenuSeparator } from '@/ui/components/Menu'
import { strokeFor } from '@/ui/components/icons'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Pagination } from '@/ui/components/Pagination'
import { Spinner } from '@/ui/components/Spinner'
import { StatusPill } from '@/ui/components/StatusPill'
import { Switch } from '@/ui/components/Switch'
import { toast } from '@/ui/components/toast'
import { Tooltip } from '@/ui/components/Tooltip'
import {
  PAGE_SIZE_OPTIONS,
  SAVE_FAILED,
  SAVE_SUCCEEDED,
  TOGGLE_FAILED,
  buildOtpProviderInput,
  configChips,
  createFormValues,
  detailRows,
  editFormValues,
  exportTitle,
  filledStars,
  messageOr,
  otpExportColumns,
  pageSlice,
  priorityLabel,
  providerCountLabel,
  providerLabel,
  thrownMessage,
  toggleInput,
  toggleSucceededMessage,
  type ConfigChip,
  type DrawerMode,
  type OtpFormValues,
  type OtpProviderRow,
} from './otpProvidersModel'
import styles from './OtpProvidersPage.module.css'
import { OtpProviderDrawer } from './OtpProviderDrawer'

const OTP_ACCESS_REQUIREMENT = [{ domain: 'config.otp-providers', actions: ['view'] }]
const STAR_NUMBERS = [1, 2, 3, 4, 5] as const

type UpsertOtpProviderData = {
  upsertOtpProvider?: { success?: boolean | null; message?: string | null } | null
}

type FormatDateTime = (date: string | Date, formatStr?: string) => string

/* The legacy provider tiles were brand-coloured gradients; here each provider keeps its own hue from the
   decorative ramp (never a semantic colour), and an unknown provider keeps the neutral bell. */
const TILE_HUES: Record<string, string | undefined> = {
  TWILIO: styles.hueRed,
  AWS_SNS: styles.hueAmb,
  MSG91: styles.hueBlu,
  TWO_FACTOR: styles.hueVio,
}

const CHIP_HUES: Record<ConfigChip['key'], string | undefined> = {
  sender: styles.chipSender,
  template: styles.chipTemplate,
  region: styles.chipRegion,
}

function ProviderGlyph({ provider }: { provider: string }) {
  const size = 18
  const stroke = strokeFor(size)
  if (provider === 'TWILIO') return <IconBrandTwilio size={size} stroke={stroke} />
  if (provider === 'AWS_SNS') return <IconBrandAws size={size} stroke={stroke} />
  if (provider === 'MSG91') return <IconMessage size={size} stroke={stroke} />
  if (provider === 'TWO_FACTOR') return <IconShieldHalf size={size} stroke={stroke} />
  return <IconBell size={size} stroke={stroke} />
}

function ProviderDetails({ row, formatDateTime }: { row: OtpProviderRow; formatDateTime: FormatDateTime }) {
  const lines = detailRows(row)
  return (
    <div className={styles.providerCell}>
      <span className={clsx(styles.providerTile, TILE_HUES[row.provider] ?? styles.hueNeutral)} aria-hidden="true">
        <ProviderGlyph provider={row.provider} />
      </span>
      <div className={styles.providerBody}>
        <div className={styles.providerTitleRow}>
          <span className={styles.providerName}>{providerLabel(row.provider)}</span>
          {row.active ? (
            <StatusPill tone="ok" icon={<IconCheck size={11} stroke={strokeFor(11)} />}>
              Active
            </StatusPill>
          ) : null}
        </div>
        {lines.length ? (
          <dl className={styles.detailList}>
            {lines.map((line) => (
              <div key={line.label} className={styles.detailRow}>
                <dt className={styles.detailTerm}>{line.label}</dt>
                <dd className={styles.detailValue}>
                  <code className={styles.detailText} title={line.value}>
                    {line.value}
                  </code>
                  <CopyButton
                    size="sm"
                    value={line.value}
                    label={`Copy ${line.label}`}
                    copiedLabel={`${line.label} copied`}
                    errorLabel="Failed to copy"
                  />
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {row.updatedAt ? (
          <p className={styles.updated}>Updated: {formatDateTime(row.updatedAt, 'MMM d, yyyy HH:mm')}</p>
        ) : null}
      </div>
    </div>
  )
}

function ConfigurationCell({ row }: { row: OtpProviderRow }) {
  const chips = configChips(row)
  if (!chips.length) return <span className={styles.noConfig}>No configuration</span>
  return (
    <ul className={styles.chips}>
      {chips.map((chip) => (
        <li key={chip.key} className={clsx(styles.chip, CHIP_HUES[chip.key])}>
          <span className={styles.chipLabel}>{chip.label}</span>
          {chip.key === 'region' ? (
            <span className={styles.chipValue}>{chip.value}</span>
          ) : (
            <code className={styles.chipValue}>{chip.value}</code>
          )}
        </li>
      ))}
    </ul>
  )
}

function Priority({ priority }: { priority: number }) {
  const filled = filledStars(priority)
  return (
    <div className={styles.priority}>
      <span className={styles.stars} aria-hidden="true">
        {STAR_NUMBERS.map((star) => (
          <IconStarFilled key={star} size={12} className={star <= filled ? styles.starOn : undefined} />
        ))}
      </span>
      <span className={styles.priorityText}>{priorityLabel(priority)}</span>
    </div>
  )
}

function RowActions({
  row,
  busy,
  onEdit,
  onToggle,
}: {
  row: OtpProviderRow
  busy: boolean
  onEdit: () => void
  onToggle: (nextActive: boolean) => void
}) {
  const name = providerLabel(row.provider)
  return (
    <span className={styles.rowActions}>
      <Tooltip content="Edit provider">
        <IconButton
          size="sm"
          label={`Edit ${name}`}
          icon={<IconPencil size={15} stroke={strokeFor(15)} />}
          onClick={onEdit}
        />
      </Tooltip>
      <span className={styles.toggle}>
        <Tooltip content={row.active ? 'Deactivate' : 'Activate'}>
          <Switch
            size="sm"
            checked={row.active}
            label={`${name} active`}
            hideLabel
            aria-disabled={busy ? true : undefined}
            aria-busy={busy ? true : undefined}
            onChange={onToggle}
          />
        </Tooltip>
        {busy ? <Spinner size="sm" decorative /> : null}
      </span>
    </span>
  )
}

export default function OtpProvidersPage() {
  // The guard wraps the data-owning content, so a denied caller starts no query and no mutation hook.
  return (
    <RBACGuard required={OTP_ACCESS_REQUIREMENT}>
      <OtpProvidersContent />
    </RBACGuard>
  )
}

interface DrawerState {
  mode: DrawerMode
  record: OtpProviderRow | null
  initialValues: OtpFormValues
  /** A fresh form for every opening. */
  key: number
}

function OtpProvidersContent() {
  const pageEyebrow = usePageEyebrow()
  const { formatDateTime } = useFormatDate()
  const [drawer, setDrawer] = useState<DrawerState | null>(null)
  const [togglingId, setTogglingId] = useState<number | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const openings = useRef(0)

  const { data, loading, refetch } = useQuery<{ otpProviders: OtpProviderRow[] }>(OTP_PROVIDERS, {
    fetchPolicy: 'network-only',
    errorPolicy: 'all',
  })

  const [saveProvider, { loading: saving }] = useMutation<UpsertOtpProviderData>(UPSERT_OTP_PROVIDER)

  const providers = useMemo(() => data?.otpProviders ?? [], [data?.otpProviders])
  const exportColumns = useMemo(() => otpExportColumns(), [])

  const { exporting, handleExport } = useTableExport({
    data: providers,
    columns: exportColumns,
    filename: 'OTP-Providers',
    sheetName: 'OTP providers',
    title: exportTitle(providers.length),
  })

  const handleToggle = async (record: OtpProviderRow, nextActive: boolean) => {
    setTogglingId(record.id)
    try {
      const { data: response } = await saveProvider({ variables: toggleInput(record, nextActive) })
      const success = response?.upsertOtpProvider?.success
      if (success) {
        toast({
          message: toggleSucceededMessage(response?.upsertOtpProvider?.message, nextActive),
          tone: 'ok',
          duration: 2000,
        })
        void refetch()
      } else {
        toast({ message: messageOr(response?.upsertOtpProvider?.message, TOGGLE_FAILED), tone: 'error', duration: 4000 })
      }
    } catch (error) {
      toast({ message: thrownMessage(error, TOGGLE_FAILED), tone: 'error', duration: 5000 })
    } finally {
      setTogglingId(null)
    }
  }

  function openDrawer(mode: DrawerMode, record?: OtpProviderRow) {
    openings.current += 1
    setDrawer({
      mode,
      record: record ?? null,
      initialValues: mode === 'edit' && record ? editFormValues(record) : createFormValues(providers),
      key: openings.current,
    })
  }

  function closeDrawer() {
    setDrawer(null)
  }

  // Named change: any thrown error is reported. Legacy reported only a plain `Error`, which an Apollo failure
  // never is, so a rejected or failed save closed nothing and said nothing.
  const submitProvider = async (values: OtpFormValues) => {
    try {
      const { data: response } = await saveProvider({ variables: { input: buildOtpProviderInput(values) } })
      const success = response?.upsertOtpProvider?.success
      if (success) {
        toast({ message: messageOr(response?.upsertOtpProvider?.message, SAVE_SUCCEEDED), tone: 'ok', duration: 3000 })
        closeDrawer()
        void refetch()
      } else {
        toast({ message: messageOr(response?.upsertOtpProvider?.message, SAVE_FAILED), tone: 'error', duration: 5000 })
      }
    } catch (error) {
      toast({ message: thrownMessage(error, SAVE_FAILED), tone: 'error', duration: 5000 })
    }
  }

  const columns: DataTableColumn<OtpProviderRow>[] = [
    {
      key: 'details',
      header: 'Provider details',
      cell: (row) => <ProviderDetails row={row} formatDateTime={formatDateTime} />,
    },
    { key: 'configuration', header: 'Configuration', cell: (row) => <ConfigurationCell row={row} /> },
    { key: 'priority', header: 'Priority', cell: (row) => <Priority priority={row.priority} /> },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <StatusPill tone={row.active ? 'ok' : 'neutral'}>{row.active ? 'Active' : 'Inactive'}</StatusPill>
      ),
    },
  ]

  const showList = !loading && providers.length > 0

  return (
    <Page maxWidth="wide">
      {/* The count is the toolbar's second line; Add Provider is the one ink button, Refresh and Export the menu. */}
      <PageHeader
        title="OTP providers"
        sub={loading ? pageEyebrow : [pageEyebrow, providerCountLabel(providers.length)].filter(Boolean).join(' · ')}
        actions={
          <Button
            variant="primary"
            icon={<IconPlus size={16} stroke={strokeFor(16)} />}
            onClick={() => openDrawer('create')}
          >
            Add provider
          </Button>
        }
        menu={
          <>
            <MenuItem icon={<IconRefresh size={16} stroke={strokeFor(16)} />} disabled={loading} onSelect={() => void refetch()}>
              Refresh
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              icon={<IconDownload size={16} stroke={strokeFor(16)} />}
              disabled={exporting || !showList}
              onSelect={() => void handleExport()}
            >
              Export Excel
            </MenuItem>
          </>
        }
      />

      <Card aria-label="OTP providers" body="table">
        <DataTable
          columns={columns}
          rows={pageSlice(providers, currentPage, pageSize)}
          rowKey={(row) => String(row.id)}
          label="OTP providers"
          state={loading ? 'loading' : 'ready'}
          width="wide"
          empty={<EmptyState title="No OTP providers found" icon={<IconInbox size={20} stroke={strokeFor(20)} />} />}
          rowActions={(row) => ({
            primary: (
              <RowActions
                row={row}
                busy={togglingId === row.id}
                onEdit={() => openDrawer('edit', row)}
                onToggle={(nextActive) => void handleToggle(row, nextActive)}
              />
            ),
          })}
        />
        {showList ? (
          <Pagination
            current={currentPage}
            pageSize={pageSize}
            total={providers.length}
            onChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            itemName="providers"
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            variant="embedded"
          />
        ) : null}
      </Card>

      {/* Mounted only while open, so each opening's form starts from the record it edits (or the defaults). */}
      {drawer ? (
        <OtpProviderDrawer
          key={drawer.key}
          mode={drawer.mode}
          record={drawer.record}
          initialValues={drawer.initialValues}
          saving={saving}
          onSubmit={submitProvider}
          onClose={closeDrawer}
        />
      ) : null}
    </Page>
  )
}
