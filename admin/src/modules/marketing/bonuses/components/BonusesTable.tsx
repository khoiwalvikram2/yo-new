import { useCallback, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  IconCircleCheck,
  IconEye,
  IconInbox,
  IconPencil,
  IconPlayerPause,
  IconPlayerStop,
  IconSend,
} from '@tabler/icons-react'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { Card } from '@/ui/components/Card'
import { confirm } from '@/ui/components/confirm'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import type { MenuItemSpec } from '@/ui/components/Menu'
import { strokeFor } from '@/ui/components/icons'
import { StatusPill } from '@/ui/components/StatusPill'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { Tooltip } from '@/ui/components/Tooltip'
import {
  CONFIRM_LABELS,
  END_CONFIRM,
  bonusAmountDisplay,
  bonusAmountTypeLabel,
  bonusDisplayStatusKey,
  bonusDisplayStatusLabel,
  bonusDomainLabel,
  bonusPlayersCell,
  bonusStatusAction,
  canDistribute,
  canEnd,
  formatBonusType,
  formatDistributionType,
  isDistributed,
  statusTab,
  type BonusCampaignRow,
} from '../bonusesListModel'
import { BONUS_STATUS_TABS_ID } from './FiltersBar'
import styles from '../BonusesListPage.module.css'

/** A row action may return the mutation's promise, so its confirmation stays busy until the server answers. */
type RowAction = (id: string) => unknown

interface BonusesTableProps {
  campaigns: BonusCampaignRow[]
  loading?: boolean
  /** The status tab in force, so the table is that tab's panel. */
  status: string
  /** The card's head: the status tabs and the search. */
  head?: ReactNode
  /** Ends a campaign (deleteBonusCampaign sets status ended; the row stays). */
  onEnd: RowAction
  onActivate?: RowAction
  onDeactivate?: RowAction
  onDistribute?: (id: string) => void
  footer?: ReactNode
}

const ICON = 15

/** The row's one visible icon: Edit. */
function EditAction({ campaign, onEdit }: { campaign: BonusCampaignRow; onEdit: () => void }) {
  return (
    <Tooltip content="Edit Campaign">
      <IconButton
        size="sm"
        label={`Edit ${campaign.name}`}
        icon={<IconPencil size={ICON} stroke={strokeFor(ICON)} />}
        onClick={onEdit}
      />
    </Tooltip>
  )
}

export function BonusesTable({ campaigns, loading, status: statusFilter, head, onEnd, onActivate, onDeactivate, onDistribute, footer }: BonusesTableProps) {
  const navigate = useNavigate()
  const { formatAmount } = useCurrency()
  const { formatDateTime } = useFormatDate()

  const formatDateDisplay = useCallback(
    (date?: string | null) => (date ? formatDateTime(date, 'dd MMM yyyy HH:mm') : '—'),
    [formatDateTime],
  )

  /* The legacy Popconfirms, now the modal confirmation (D5) with the same copy and Yes / No. The
     confirmation stays open, busy, until the mutation answers; its own toasts report the outcome. */
  const requestStatusChange = (campaign: BonusCampaignRow) => {
    const status = bonusStatusAction(campaign)
    const run = status.action === 'deactivate' ? onDeactivate : onActivate
    if (!run) return
    void confirm({
      title: status.title,
      description: status.description,
      ...CONFIRM_LABELS,
      onConfirm: async () => {
        await run(campaign.id)
      },
    })
  }

  const requestEnd = (campaign: BonusCampaignRow) => {
    void confirm({
      title: END_CONFIRM.title,
      description: END_CONFIRM.description,
      ...CONFIRM_LABELS,
      onConfirm: async () => {
        await onEnd(campaign.id)
      },
    })
  }

  const columns: DataTableColumn<BonusCampaignRow>[] = [
    {
      key: 'campaign',
      header: 'Campaign',
      cell: (campaign) => (
        <div className={styles.stack}>
          <span className={styles.campaignName}>{campaign.name}</span>
          <span className={styles.secondary}>{bonusDomainLabel(campaign.domain)}</span>
        </div>
      ),
    },
    { key: 'type', header: 'Type', cell: (campaign) => formatBonusType(campaign.type) },
    {
      key: 'status',
      header: 'Status',
      cell: (campaign) => (
        <div className={styles.stack}>
          <span><StatusPill status={bonusDisplayStatusKey(campaign)}>{bonusDisplayStatusLabel(campaign)}</StatusPill></span>
          {/* A distributed direct bonus: one caption with the date (the legacy second pill and its hover-only date). */}
          {isDistributed(campaign) ? (
            <span className={styles.secondary}>Distributed {formatDateDisplay(campaign.distributedAt)}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'distribution',
      header: 'Distribution',
      cell: (campaign) => formatDistributionType(campaign.distributionType),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      cell: (campaign) => {
        const amountType = bonusAmountTypeLabel(campaign)
        return (
          <div className={styles.stack}>
            <span className={styles.figure}>{bonusAmountDisplay(campaign, formatAmount)}</span>
            {amountType ? <span className={styles.secondary}>{amountType}</span> : null}
          </div>
        )
      },
    },
    {
      key: 'players',
      header: 'Players',
      align: 'right',
      cell: (campaign) => {
        const players = bonusPlayersCell(campaign)
        return (
          <div className={styles.stack}>
            <span className={styles.figure}>{players.count}</span>
            {players.perPlayer ? <span className={styles.secondary}>{players.perPlayer}</span> : null}
          </div>
        )
      },
    },
    { key: 'startDate', header: 'Start date', cell: (campaign) => formatDateDisplay(campaign.startDate) },
    { key: 'endDate', header: 'End date', cell: (campaign) => formatDateDisplay(campaign.endDate) },
  ]

  const statusHandlerFor = (campaign: BonusCampaignRow) =>
    (bonusStatusAction(campaign).action === 'deactivate' ? onDeactivate : onActivate)

  const view = (campaign: BonusCampaignRow) => navigate(`/bonuses/${campaign.id}`)

  // Edit is the one visible icon; the other actions, in their legacy order, are the row's "…" menu.
  const rowMenu = (campaign: BonusCampaignRow): MenuItemSpec[] => {
    const status = bonusStatusAction(campaign)
    return [
      ...(canDistribute(campaign) && onDistribute
        ? [{ key: 'distribute', label: 'Distribute to users', icon: <IconSend size={ICON} stroke={strokeFor(ICON)} />, onSelect: () => onDistribute(campaign.id) }]
        : []),
      { key: 'view', label: 'View details', icon: <IconEye size={ICON} stroke={strokeFor(ICON)} />, onSelect: () => view(campaign) },
      ...(statusHandlerFor(campaign)
        ? [{
            key: 'status',
            label: status.tooltip,
            icon: status.action === 'deactivate'
              ? <IconPlayerPause size={ICON} stroke={strokeFor(ICON)} />
              : <IconCircleCheck size={ICON} stroke={strokeFor(ICON)} />,
            onSelect: () => requestStatusChange(campaign),
          }]
        : []),
      ...(canEnd(campaign)
        ? [{ key: 'end', label: 'End campaign', tone: 'danger' as const, icon: <IconPlayerStop size={ICON} stroke={strokeFor(ICON)} />, onSelect: () => requestEnd(campaign) }]
        : []),
    ]
  }

  /* The card has no title: the toolbar names the page and counts the campaigns; Export Excel is in the
     toolbar's menu. A row opens the campaign. */
  return (
    <Card body="table">
      {head}
      <div
        role="tabpanel"
        id={tabPanelId(BONUS_STATUS_TABS_ID, statusTab(statusFilter))}
        aria-labelledby={tabId(BONUS_STATUS_TABS_ID, statusTab(statusFilter))}
      >
        <DataTable
          columns={columns}
          rows={campaigns}
          rowKey={(campaign) => campaign.id}
          label="Bonus campaigns"
          state={loading ? 'loading' : 'ready'}
          width="wide"
          empty={<EmptyState title="No bonus campaigns found" icon={<IconInbox size={20} stroke={strokeFor(20)} />} />}
          onRowActivate={view}
          card={(campaign) => ({
            title: campaign.name,
            value: bonusAmountDisplay(campaign, formatAmount),
            meta: `${bonusDisplayStatusLabel(campaign)} · ${formatBonusType(campaign.type)}`,
          })}
          rowActions={(campaign) => ({
            primary: <EditAction campaign={campaign} onEdit={() => navigate(`/bonuses/${campaign.id}/edit`)} />,
            menu: rowMenu(campaign),
          })}
        />
      </div>
      {footer}
    </Card>
  )
}
