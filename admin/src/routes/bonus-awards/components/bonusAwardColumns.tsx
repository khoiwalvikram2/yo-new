import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import clsx from 'clsx'
import { Button } from '@/ui/components/Button'
import type { DataTableColumn } from '@/ui/components/DataTable'
import type { MenuItemSpec } from '@/ui/components/Menu'
import { Meter } from '@/ui/components/Meter'
import { StatusPill } from '@/ui/components/StatusPill'
import {
  bonusAwardPlayerContact,
  bonusAwardPlayerName,
  bonusAwardRowActionKind,
  bonusAwardStatusLabel,
  formatWageringPair,
  wageringProgressPercent,
  type BonusAwardRow,
} from '../bonusAwardsModel'
import { sentenceCase } from '../bonusAwardsLabels'
import styles from '../BonusAwardsListPage.module.css'

type FormatDate = (date: string | Date, formatStr?: string) => string

export interface BonusAwardColumnDeps {
  formatAmount: (amount: number, currency?: string) => string
  formatDate: FormatDate
  formatTime: FormatDate
  isAgent: boolean
}

/** A date over its time, the legacy `dd MMM yy` / `HH:mm:ss` pair. */
function dateTimeCell(value: string, formatDate: FormatDate, formatTime: FormatDate) {
  return (
    <time dateTime={value} className={styles.stack}>
      <span>{formatDate(value, 'dd MMM yy')}</span>
      <span className={styles.secondary}>{formatTime(value, 'HH:mm:ss')}</span>
    </time>
  )
}

/** The card's terms on two lines at most: distribution and trigger, then first deposit and completion. */
function detailLines(row: BonusAwardRow, { formatAmount, formatDate }: BonusAwardColumnDeps): [string, string] {
  const terms = [
    row.distributionType ? `${sentenceCase(row.distributionType)} distribution` : '',
    row.triggerAmount != null ? `Trigger ${formatAmount(Number(row.triggerAmount), row.currency)}` : '',
  ]
  const progress = [
    row.firstDepositRequired === true ? `First deposit (${row.firstDepositUnlocked ? 'unlocked' : 'locked'})` : '',
    row.completedAt ? `Done ${formatDate(row.completedAt, 'dd MMM yy')}` : '',
  ]
  return [terms.filter(Boolean).join(' · '), progress.filter(Boolean).join(' · ')]
}

export function bonusAwardColumns(deps: BonusAwardColumnDeps): DataTableColumn<BonusAwardRow>[] {
  const { formatAmount, formatDate, formatTime, isAgent } = deps
  const dateCell = (value: string | null | undefined) =>
    value ? dateTimeCell(value, formatDate, formatTime) : <span className={styles.dim}>—</span>
  return [
    { key: 'id', header: 'ID', cell: (row) => row.id, emphasis: 'id' },
    {
      key: 'campaign',
      header: 'Campaign',
      cell: (row) => (
        <div className={clsx(styles.stack, styles.campaign)}>
          {isAgent ? (
            <span className={clsx(styles.name, styles.truncate)}>{row.campaignName}</span>
          ) : (
            <Link to={`/bonuses/${row.campaignId}`} className={clsx(styles.link, styles.truncate)}>
              {row.campaignName}
            </Link>
          )}
          <span className={styles.secondary}>#{row.campaignId}</span>
        </div>
      ),
    },
    {
      key: 'player',
      header: 'Player',
      cell: (row) => (
        <div className={styles.stack}>
          <Link to={`/players/profile/${row.userId}`} className={styles.link}>
            {bonusAwardPlayerName(row)}
          </Link>
          <span className={styles.secondary}>{bonusAwardPlayerContact(row)}</span>
        </div>
      ),
    },
    { key: 'domain', header: 'Domain', cell: (row) => sentenceCase(row.domain) || '—' },
    { key: 'type', header: 'Type', cell: (row) => sentenceCase(row.type) || '—' },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      emphasis: 'key',
      cell: (row) => formatAmount(Number(row.amount), row.currency),
    },
    {
      key: 'wagering',
      header: 'Wagering',
      cell: (row) => {
        const wageringPct = wageringProgressPercent(row.currentWagering, row.wageringReq)
        return (
          <div className={styles.stack}>
            <span className={styles.figure}>{formatWageringPair(row.currentWagering, row.wageringReq)}</span>
            {wageringPct == null ? (
              <span className={styles.dim}>—</span>
            ) : (
              <span className={styles.progress}>
                <Meter value={wageringPct} className={styles.meter} />
                <span className={styles.percent}>{`${wageringPct}%`}</span>
              </span>
            )}
          </div>
        )
      },
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => <StatusPill status={row.status}>{bonusAwardStatusLabel(row.status)}</StatusPill>,
    },
    {
      key: 'changedBy',
      header: 'Changed by',
      cell: (row) => (
        <div className={clsx(styles.stack, styles.actor)}>
          <span className={styles.truncate}>{row.statusUpdatedByName || '—'}</span>
          {row.statusUpdatedByPhone ? <span className={styles.secondary}>{row.statusUpdatedByPhone}</span> : null}
        </div>
      ),
    },
    {
      key: 'remark',
      header: 'Remark',
      cell: (row) => <span className={clsx(styles.remark, styles.clamp)}>{row.statusUpdatedByRemark || '—'}</span>,
    },
    { key: 'statusAt', header: 'Status at', cell: (row) => dateCell(row.statusUpdatedAt) },
    { key: 'awarded', header: 'Awarded', cell: (row) => dateCell(row.awardedAt) },
    { key: 'expires', header: 'Expires', cell: (row) => dateCell(row.expiresAt) },
    {
      key: 'details',
      header: 'Details',
      cell: (row) => {
        const [terms, progress] = detailLines(row, deps)
        if (!terms && !progress) return <span className={styles.dim}>—</span>
        return (
          <div className={clsx(styles.stack, styles.details)}>
            {terms ? <span>{terms}</span> : null}
            {progress ? <span className={styles.secondary}>{progress}</span> : null}
          </div>
        )
      },
    },
  ]
}

export interface BonusAwardRowHandlers {
  busy: boolean
  /** Remembers the control a dialog returns focus to. */
  rememberTrigger: (trigger: HTMLElement | null) => void
  onActivate: (row: BonusAwardRow) => void
  onSetStatus: (awardId: string, nextStatus: 'cancelled' | 'expired') => void
  onForfeit: (row: BonusAwardRow) => void
}

/** The row's "…" menu button, which a dialog opened from one of its items returns focus to. */
function rowMenuTrigger(id: string): HTMLElement | null {
  const label = `More actions for ${id}`
  return Array.from(document.querySelectorAll<HTMLElement>('button[aria-label]')).find(
    (button) => button.getAttribute('aria-label') === label,
  ) ?? null
}

/* Pending cards show Activate with Cancel and Mark expired in the row menu; active cards keep Forfeit in the
   menu; any other status has no action. Each control names its card, since every row repeats the same words. */
export function bonusAwardRowActions(
  row: BonusAwardRow,
  { busy, rememberTrigger, onActivate, onSetStatus, onForfeit }: BonusAwardRowHandlers,
): { primary?: ReactNode; menu?: MenuItemSpec[] } {
  const id = String(row.id)
  const fromMenu = (open: () => void) => () => {
    rememberTrigger(rowMenuTrigger(id))
    open()
  }
  const kind = bonusAwardRowActionKind(row.status)
  if (kind === 'pending') {
    return {
      primary: (
        <Button
          size="xs"
          disabled={busy}
          aria-label={`Activate bonus card ${id}`}
          onClick={(event: MouseEvent<HTMLElement>) => {
            rememberTrigger(event.currentTarget)
            onActivate(row)
          }}
        >
          Activate
        </Button>
      ),
      menu: [
        { key: 'cancel', label: 'Cancel (revoke)', tone: 'danger', disabled: busy, onSelect: fromMenu(() => onSetStatus(id, 'cancelled')) },
        { key: 'expire', label: 'Mark expired', disabled: busy, onSelect: fromMenu(() => onSetStatus(id, 'expired')) },
      ],
    }
  }
  if (kind === 'active') {
    return {
      menu: [{ key: 'forfeit', label: 'Forfeit', tone: 'danger', disabled: busy, onSelect: fromMenu(() => onForfeit(row)) }],
    }
  }
  return {}
}
