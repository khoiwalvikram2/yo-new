import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useVIPTiers, useVIPStats, useVIPNearNext, useVIPValidate } from '@/modules/vip'
import type { VIPTier } from '@/modules/vip/types'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { useTableExport } from '@/shared/hooks/useTableExport'
import type { TableExportColumn } from '@/shared/utils/tableExport'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Card } from '@/ui/components/Card'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { MenuItem, type MenuItemSpec } from '@/ui/components/Menu'
import { Button } from '@/ui/components/Button'
import { buttonClassName } from '@/ui/components/buttonClassName'
import { Badge } from '@/ui/components/Badge'
import { StatusPill } from '@/ui/components/StatusPill'
import { Notice } from '@/ui/components/Notice'
import { EmptyState } from '@/ui/components/EmptyState'
import { useVipTierActions } from './useVipTierActions'
import { tierStatusChange } from './vipTierActionsModel'
import styles from './TiersPage.module.css'

// GraphQL String serializes a Date as a millisecond timestamp. Also accept
// ISO dates so both API representations render/export in the tenant timezone.
function tierCreatedDate(value?: string): Date | null {
  if (!value) return null
  const date = new Date(/^-?\d{13}$/.test(value) ? Number(value) : value)
  return Number.isFinite(date.getTime()) ? date : null
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** The toolbar's second line: the nav group and how many tiers are active. */
function tiersLine(group: string | null, active: number, total: number, known: boolean): string | undefined {
  const count = known ? `${active} of ${plural(total, 'tier', 'tiers')} active` : undefined
  return [group, count].filter(Boolean).join(' · ') || undefined
}

export default function VIPTiersPage() {
  return <RBACGuard required={[{ domain: 'vip.tiers', actions: ['view'] }]}><VIPTiersPageContent /></RBACGuard>
}

function VIPTiersPageContent() {
  const eyebrow = usePageEyebrow()
  const { data: tiersData, loading, error, refetch } = useVIPTiers()
  const { data: statsData } = useVIPStats()
  // Preserve the existing near-next query scope. Its legacy view is a placeholder.
  useVIPNearNext(0.2, 8)
  const { data: validateData, refetch: refetchValidate, loading: validating } = useVIPValidate()
  // A status change or delete reshapes the ladder, so the Validation card is read again.
  const tierActions = useVipTierActions({ onChanged: () => { void refetchValidate() } })
  const { formatAmount, convertFromWhitelabelCurrency, getWhitelabelBaseCurrencyCode } = useCurrency()
  const { formatDate, formatTime } = useFormatDate()
  const tiers = useMemo(() => [...(tiersData?.vipTiers || [])].sort((a, b) => a.level - b.level), [tiersData?.vipTiers])
  const active = tiers.filter((tier) => tier.status === 'active').length
  const stats = statsData?.vipStats
  const exportColumns = useMemo<TableExportColumn<VIPTier>[]>(() => [
    { header: 'Name', key: 'name', width: 20, getter: (tier) => tier.name ?? '' },
    { header: 'Level', key: 'level', width: 8, getter: (tier) => tier.level ?? 0 },
    { header: 'Min Monthly Deposit', key: 'minMonthlyDeposit', width: 18, getter: (tier) => tier.minMonthlyDeposit ?? null },
    { header: 'Benefits Count', key: 'benefitsCount', width: 14, getter: (tier) => tier.benefits?.length ?? 0 },
    { header: 'Perks Count', key: 'perksCount', width: 12, getter: (tier) => tier.perks?.length ?? 0 },
    { header: 'Status', key: 'status', width: 10, getter: (tier) => tier.status ?? '' },
    { header: 'Created', key: 'createdAt', width: 20, getter: (tier) => {
      const created = tierCreatedDate(tier.createdAt)
      return created ? formatDate(created) : ''
    } },
  ], [formatDate])
  const { exporting, handleExport } = useTableExport({ data: tiers, columns: exportColumns,
    filename: 'VIP-Tiers', sheetName: 'VIP Tiers', title: `VIP Tiers — ${tiers.length} tier(s)` })
  const columns: DataTableColumn<VIPTier>[] = [
    { key: 'tier', header: 'Tier details', cell: (tier) => <div className={styles.identity}>
      <span className={styles.swatch} style={{ backgroundColor: tier.color }} aria-hidden="true" />
      <div><div className={styles.name}><Link to={`/vip/tiers/${tier.id}`} className={styles.nameLink}>{tier.name}</Link></div>
        <div className={styles.secondary}>{plural(tier.benefits.length, 'benefit', 'benefits')} · {plural(tier.perks.length, 'perk', 'perks')}</div></div></div> },
    { key: 'level', header: 'Level', cell: (tier) => <Badge label={<>Level {tier.level}</>} /> },
    { key: 'deposit', header: 'Min monthly deposit', align: 'right',
      cell: (tier) => formatAmount(convertFromWhitelabelCurrency(tier.minMonthlyDeposit), getWhitelabelBaseCurrencyCode()) },
    { key: 'members', header: 'Members', align: 'right', cell: (tier) => {
      const distribution = stats?.tierDistribution.find((item) => item.tierId === tier.id)
      return <div><strong>{distribution?.memberCount || 0}</strong>{distribution ? <div className={styles.secondary}>{distribution.percentage.toFixed(1)}%</div> : null}</div>
    } },
    { key: 'status', header: 'Status', cell: (tier) => <StatusPill tone={tier.status === 'active' ? 'ok' : 'muted'}>{tier.status === 'active' ? 'Active' : 'Inactive'}</StatusPill> },
    { key: 'created', header: 'Created', cell: (tier) => {
      const created = tierCreatedDate(tier.createdAt)
      return created ? <div>{formatDate(created, 'MMM d, yyyy')}<div className={styles.secondary}>{formatTime(created, 'HH:mm')}</div></div> : '—'
    } },
  ]
  /* Edit stays in sight; the status change and Delete wait in the row's menu, for the roles that may make them. */
  const rowActions = (tier: VIPTier) => {
    const change = tierStatusChange(tier)
    const menu: MenuItemSpec[] = [
      ...(tierActions.canChangeStatus ? [{ key: 'status', label: change.label, onSelect: () => tierActions.requestStatusChange(tier) }] : []),
      ...(tierActions.canDelete ? [{ key: 'delete', label: 'Delete', tone: 'danger' as const, onSelect: () => tierActions.requestDelete(tier) }] : []),
    ]
    return {
      primary: <Link to={`/vip/tiers/${tier.id}/edit`} className={buttonClassName({ size: 'sm' })} aria-label={`Edit ${tier.name}`}>Edit</Link>,
      menu,
    }
  }
  const issues: { code: string; message: string }[] = validateData?.vipTierValidate || []
  return <Page maxWidth="wide">
    <PageHeader title="VIP tiers management" sub={tiersLine(eyebrow, active, tiers.length, Boolean(tiersData))}
      actions={<Link to="/vip/tiers/create" className={buttonClassName({ variant: 'primary' })}>Add tier</Link>}
      menu={<MenuItem disabled={!tiers.length || loading || exporting} onSelect={() => { void handleExport() }}>Export Excel</MenuItem>} />
    <div className={styles.workspace}>
      <StatStrip label="VIP summary">
        <Stat variant="bare" label="Active tiers" value={active} />
        <Stat variant="bare" label="Total members" value={stats?.totalMembers?.toLocaleString() ?? '—'} />
        <Stat variant="bare" label="Active members" value={stats?.activeMembers?.toLocaleString() ?? '—'} />
        <Stat variant="bare" label="Points awarded" value={stats?.totalPointsAwarded?.toLocaleString() ?? '—'} />
      </StatStrip>
      {error && tiers.length ? <Notice tone="error">{error.message}</Notice> : null}
      <Card body="table">
        <DataTable columns={columns} rows={tiers} rowKey={(tier) => tier.id} label="VIP tiers"
          state={loading ? 'loading' : error && !tiers.length ? 'error' : 'ready'} error={error?.message}
          onRetry={() => void refetch()} empty={<EmptyState title="No VIP tiers configured" />} pagination={false} width="wide"
          rowActions={rowActions} />
      </Card>
      <Card title="Validation" tools={<Button loading={validating} onClick={() => { void refetchValidate() }}>Re-run</Button>}>
        {issues.length ? <ul className={styles.issues}>{issues.map((issue, index) => <li key={index}><strong>[{issue.code}]</strong> {issue.message}</li>)}</ul> :
          <Notice tone="ok">All good. No validation issues.</Notice>}
      </Card>
    </div>
  </Page>
}
