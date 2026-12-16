import { useMemo, useRef, useState, type ReactNode } from 'react'
import { IconEye, IconInbox } from '@tabler/icons-react'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { QtechRoundHost } from '@/modules/qtech/QtechRoundLink'
import { Card } from '@/ui/components/Card'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { strokeFor } from '@/ui/components/icons'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { sentenceCase } from '@/routes/sports/pageText'
import { BET_DOMAIN_TABS_ID } from '../betDomainTabs'
import {
  betColumnSet,
  betDomainLabel,
  betPL,
  betRowKey,
  betStake,
  betStatusLabel,
  matkaMultiplierLabel,
  sportsEventPath,
  sportsOddsLabel,
  type BetColumnSet,
  type BetDomain,
  type BetItem,
  type CasinoBetItem,
  type MatkaBetItem,
  type SportsBetItem,
} from '../betListModel'
import { AmountCell, Dash, PLCell, PlayerCell, SideBadge, StatusBadge, TwoLines, type FormatAmount } from './BetCells'
import { BetDetailsDrawer } from './BetDetailsDrawer'
import styles from '../BetListPage.module.css'

/* ---------- columns ---------- */

/* The columns an operator scans: when, who, on what, the pick, the money and the status. The rest of a bet
   (domain, wallet, campaign, side, liability or payout, result, device or round) is in the drawer the row
   opens. The set follows the rows on the page (betColumnSet): one domain gets its own, a mix the shared one. */

interface ColumnContext {
  formatAmount: FormatAmount
  formatDate: (date: string, pattern?: string) => string
  formatTime: (date: string, pattern?: string) => string
}

type BetColumn = DataTableColumn<BetItem>

const asSports = (render: (row: SportsBetItem) => ReactNode) => (row: BetItem) => render(row as SportsBetItem)
const asCasino = (render: (row: CasinoBetItem) => ReactNode) => (row: BetItem) => render(row as CasinoBetItem)
const asMatka = (render: (row: MatkaBetItem) => ReactNode) => (row: BetItem) => render(row as MatkaBetItem)

/** The matka market's second line: its type and session, whichever it has. */
const matkaMeta = (row: MatkaBetItem) =>
  [row.matkaType, row.marketSession].filter(Boolean).map((value) => sentenceCase(String(value))).join(' · ')

function SportsEventCell({ row, meta }: { row: SportsBetItem; meta?: string }) {
  const path = sportsEventPath(row)
  if (!path) return <Dash />
  return <TwoLines primary={row.eventName ?? row.leagueName ?? path} secondary={meta ?? row.marketName} title={path} />
}

function SelectionCell({ row }: { row: SportsBetItem }) {
  if (!row.selectionName && !row.side) return <Dash />
  return <TwoLines primary={row.selectionName || '—'} secondary={row.side ? <SideBadge side={row.side} /> : undefined} />
}

function NumbersCell({ row }: { row: MatkaBetItem }) {
  if (!row.betNumbers) return <Dash />
  return <TwoLines primary={<span className={styles.mono}>{row.betNumbers}</span>} secondary={row.bidType ? sentenceCase(row.bidType) : undefined} />
}

function head(ctx: ColumnContext): BetColumn[] {
  return [
    {
      key: 'time',
      header: 'Placed',
      minWidth: 84,
      cell: (row) => (
        <span className={styles.stack}>
          <span>{ctx.formatDate(row.createdAt, 'dd MMM yy')}</span>
          <span className={styles.secondary}>{ctx.formatTime(row.createdAt, 'HH:mm:ss')}</span>
        </span>
      ),
    },
    { key: 'player', header: 'Player', minWidth: 120, cell: (row) => <PlayerCell row={row} /> },
  ]
}

function tail(ctx: ColumnContext, odds?: BetColumn): BetColumn[] {
  return [
    {
      key: 'stake',
      header: 'Stake',
      align: 'right',
      minWidth: 90,
      cell: (row) => <AmountCell value={betStake(row)} currency={row.currency} formatAmount={ctx.formatAmount} bold />,
    },
    ...(odds ? [odds] : []),
    {
      key: 'pl',
      header: 'P/L',
      align: 'right',
      minWidth: 90,
      cell: (row) => <PLCell value={betPL(row)} currency={row.currency} formatAmount={ctx.formatAmount} />,
    },
    { key: 'status', header: 'Status', minWidth: 90, cell: (row) => <StatusBadge status={row.status} /> },
  ]
}

function betColumns(set: BetColumnSet, ctx: ColumnContext): BetColumn[] {
  if (set === 'SPORTS') {
    return [
      ...head(ctx),
      { key: 'event', header: 'Event', minWidth: 160, cell: asSports((row) => <SportsEventCell row={row} />) },
      { key: 'selection', header: 'Selection', minWidth: 110, cell: asSports((row) => <SelectionCell row={row} />) },
      ...tail(ctx, { key: 'odds', header: 'Odds', align: 'right', minWidth: 70, cell: asSports((row) => sportsOddsLabel(row, true) ?? <Dash />) }),
    ]
  }
  if (set === 'CASINO') {
    return [
      ...head(ctx),
      {
        key: 'game',
        header: 'Game',
        minWidth: 160,
        cell: asCasino((row) => <TwoLines primary={row.gameName || '—'} secondary={row.vendorName} />),
      },
      ...tail(ctx),
    ]
  }
  if (set === 'MATKA') {
    return [
      ...head(ctx),
      {
        key: 'matka',
        header: 'Matka',
        minWidth: 140,
        cell: asMatka((row) => <TwoLines primary={row.marketName || '—'} secondary={matkaMeta(row)} />),
      },
      { key: 'numbers', header: 'Numbers', minWidth: 90, cell: asMatka((row) => <NumbersCell row={row} />) },
      ...tail(ctx, { key: 'multiplier', header: 'Multiplier', align: 'right', minWidth: 80, cell: asMatka((row) => matkaMultiplierLabel(row) ?? '—') }),
    ]
  }
  return [
    ...head(ctx),
    {
      key: 'event_game',
      header: 'Event / game',
      minWidth: 160,
      cell: (row) => {
        const domain = betDomainLabel(row.__typename)
        const meta = (detail?: string | null) => [domain, detail].filter(Boolean).join(' · ')
        if (row.__typename === 'SportsBet') return <SportsEventCell row={row} meta={meta(row.marketName)} />
        if (row.__typename === 'CasinoBet') return <TwoLines primary={row.gameName || '—'} secondary={meta(row.vendorName)} />
        return <TwoLines primary={row.marketName || '—'} secondary={meta(matkaMeta(row))} />
      },
    },
    {
      key: 'selection',
      header: 'Selection',
      minWidth: 100,
      cell: (row) => {
        if (row.__typename === 'SportsBet') return <SelectionCell row={row} />
        if (row.__typename === 'MatkaBet') return <NumbersCell row={row} />
        return <Dash />
      },
    },
    ...tail(ctx, {
      key: 'odds',
      header: 'Odds',
      align: 'right',
      minWidth: 70,
      cell: (row) => {
        if (row.__typename === 'SportsBet') return sportsOddsLabel(row, false) ?? <Dash />
        if (row.__typename === 'MatkaBet') return matkaMultiplierLabel(row) ?? '—'
        return <Dash />
      },
    }),
  ]
}

/** A phone's card: the player and the stake, then what the bet is on and its status. */
function betCard(row: BetItem, formatAmount: FormatAmount) {
  const on = row.__typename === 'SportsBet'
    ? row.eventName ?? sportsEventPath(row)
    : row.__typename === 'CasinoBet' ? row.gameName : row.marketName
  return {
    title: row.userName ?? row.userId ?? '—',
    value: <AmountCell value={betStake(row)} currency={row.currency} formatAmount={formatAmount} bold />,
    meta: [on, betStatusLabel(row.status)].filter(Boolean).join(' · '),
  }
}

/* ---------- the table card ---------- */

type BetListTableProps = {
  items: BetItem[]
  loading: boolean
  /** The list query's error message: the table says so and offers a retry (the page raises the toast). */
  error?: string | null
  onRetry?: () => void
  /** The card's head: the domain tabs, the one search, the period and the Filters button. */
  head?: ReactNode
  /** The domain tab in force: the table is its panel. */
  domain?: BetDomain
  footer?: ReactNode
}

/** The Bet List card, inside the host of its one QTech round drawer (the bet drawer's "QTech detail" opens it). */
export function BetListTable(props: BetListTableProps) {
  return (
    <QtechRoundHost>
      <BetListTableCard {...props} />
    </QtechRoundHost>
  )
}

/** The page's one table card. It carries no title: the toolbar names the page and counts the bets. */
function BetListTableCard({ items, loading, error, onRetry, head: cardHead, domain, footer }: BetListTableProps) {
  const { formatAmount } = useCurrency()
  const { formatDate, formatTime } = useFormatDate()
  const [openKey, setOpenKey] = useState<string | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const openRow = openKey ? items.find((row) => betRowKey(row) === openKey) ?? null : null

  const open = (row: BetItem) => {
    if (document.activeElement instanceof HTMLElement) trigger.current = document.activeElement
    setOpenKey(betRowKey(row))
  }

  const columnSet = betColumnSet(items)
  const columns = useMemo(
    () => betColumns(columnSet, { formatAmount, formatDate, formatTime }),
    [columnSet, formatAmount, formatDate, formatTime],
  )

  return (
    <Card body="table">
      {cardHead}
      <div
        role={domain ? 'tabpanel' : undefined}
        id={domain ? tabPanelId(BET_DOMAIN_TABS_ID, domain) : undefined}
        aria-labelledby={domain ? tabId(BET_DOMAIN_TABS_ID, domain) : undefined}
      >
        <DataTable
          columns={columns}
          rows={items}
          rowKey={betRowKey}
          label="Bets"
          state={error && !loading ? 'error' : loading ? 'loading' : 'ready'}
          error={error ?? undefined}
          onRetry={onRetry}
          onRowActivate={open}
          openRowKey={openKey ?? undefined}
          card={(row) => betCard(row, formatAmount)}
          rowActions={(row) => ({
            primary: (
              <IconButton
                size="sm"
                label={`View bet ${row.id}`}
                icon={<IconEye size={15} stroke={strokeFor(15)} />}
                onClick={() => open(row)}
              />
            ),
          })}
          empty={<EmptyState title="No bets found" icon={<IconInbox size={20} stroke={strokeFor(20)} />} />}
        />
      </div>
      {footer}
      <BetDetailsDrawer row={openRow} onClose={() => setOpenKey(null)} restoreFocusTo={trigger} />
    </Card>
  )
}
