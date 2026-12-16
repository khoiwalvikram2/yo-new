import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { StatusPill } from '@/ui/components/StatusPill'
import type { PaginationProps } from '@/ui/components/Pagination'
import { listColumns, playerListModuleView, type PlayerColumn, type SearchPlayer } from '../playersSearchModel'
import { balanceOf, playerCell, playerStatus, usePlayerMoney, type CellContext } from './playerCells'
import { usePlayerActions, type PlayerActionHandlers } from './usePlayerActions'
import styles from '../PlayersSearch.module.css'

type PlayersTableProps = {
  players: SearchPlayer[]
  fetching: boolean
  parentType?: string // 'ALL', 'DIRECT', 'SHARING', 'CREDIT', 'COMMISSION', 'SUB_AGENTS'
  loggedInAgentSchemeType?: string // 'SHARING', 'CREDIT', 'COMMISSION' - scheme type of logged-in agent
  convertFromWhitelabelCurrency: (n: number) => number
  /** Opens the player's details drawer: the row, its name, or (on a phone) its card. */
  onOpen: (p: SearchPlayer) => void
  /** The player whose drawer is open, marked in the list. */
  openId?: string | null
  actions: PlayerActionHandlers
  pagination: PaginationProps
}

const NUMERIC = new Set<PlayerColumn>(['Balance', 'Deposits', 'Withdrawals', 'P/L'])

/** The players list: one line a cell (a quiet second line at most), figures on the right, one "…" a row. Phone,
 *  remark, counts, exposure, commission, turnover and last activity are in the details drawer the row opens. */
export function PlayersTable({ players, fetching, parentType = 'ALL', loggedInAgentSchemeType, convertFromWhitelabelCurrency, onOpen, openId, actions, pagination }: PlayersTableProps) {
  const agent = useAuthStore(s => s.agent)
  const permissions = useAuthStore(s => s.permissions)
  const money = usePlayerMoney(convertFromWhitelabelCurrency)
  const menuFor = usePlayerActions()
  const context: CellContext = {
    money,
    canViewWallet: !!agent || hasPermissionWithNested(permissions, 'players.wallet', 'view'),
    canViewCredit: !!agent || hasPermissionWithNested(permissions, 'players.credit', 'view'),
    // A module switched off for the whitelabel takes its row details with it (owner 2026-12-10).
    modules: playerListModuleView(useModulesOff()),
    onOpen,
  }
  const columns: DataTableColumn<SearchPlayer>[] = listColumns(parentType, loggedInAgentSchemeType).map(column => ({
    key: column,
    header: column,
    cell: u => playerCell(column, u, context),
    align: NUMERIC.has(column) ? 'right' : undefined,
    minWidth: column === 'Player' ? 180 : column === 'Status' ? 120 : 136,
    // the player column takes the room a wide window adds, so the figures and the "…" keep to the right edge
    width: column === 'Player' ? '100%' : column === 'Status' ? 120 : 136,
  }))
  return <DataTable label="Players" className={styles.table} columns={columns} rows={players} rowKey={u => u.id}
    state={fetching ? 'loading' : 'ready'} empty={<EmptyState inset="none" title="No players found" />} onRowActivate={onOpen} openRowKey={openId ?? undefined}
    rowActions={u => ({ menu: menuFor(u, actions) })}
    card={u => { const { tone, word } = playerStatus(u.status); return { title: u.name || u.username || u.id, value: balanceOf(u, context).value, meta: <>{u.username ? '@' + u.username : 'ID ' + u.id}<StatusPill tone={tone}>{word}</StatusPill></> } }}
    pagination={{ ...pagination, itemName: 'players', variant: 'embedded', formatSummary: s => `${s.range} of ${s.total.toLocaleString()}` }} />
}
