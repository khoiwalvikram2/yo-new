import type { Player, PlayerListStats } from '@/shared/types/player'
import type { ChipAccount } from '@/lib/graphql/chips'
import type { AdminModule } from '@/shared/core/adminModules'
import { modulesOffNow } from '@/shared/core/moduleAccessStore'
export interface SearchPlayerStats extends PlayerListStats { manualDepositCount?: number | null; manualWithdrawalCount?: number | null }
/** A list row; a credit player also carries its chips account (spec 2026-11-02 §7: Player.chips, batch-resolved). */
export interface SearchPlayer extends Omit<Player, 'stats'> { stats?: SearchPlayerStats; chips?: ChipAccount | null }
export interface StatsRow { playerId: string; stats?: SearchPlayerStats }
export const EMPTY_PLAYERS: SearchPlayer[] = []
export function playerQueryScope(parentType: string, isAgent: boolean) {
  return { parentType: isAgent || parentType === 'ALL' ? undefined : parentType, onlyDirect: isAgent ? parentType === 'DIRECT' ? true : parentType === 'SUB_AGENTS' ? false : undefined : undefined }
}
export const isCreditPlayer = (type?: string | null) => type?.toUpperCase().trim() === 'AGENT_CREDIT' || type?.toUpperCase().trim() === 'WHITELABEL_CREDIT'
/** The player-type views, as segmented tabs. A commission agent's players are one list, so it gets none. Agents
 *  switched off for the whitelabel (owner 2026-12-10): no agent-parent groups. */
export function playerTabOptions(scheme?: string, off: readonly AdminModule[] = modulesOffNow()) {
  if (off.includes('agents')) return scheme ? [] : [{ label: 'All', value: 'ALL' }, { label: 'Direct', value: 'DIRECT' }]
  return scheme === 'COMMISSION' ? [] : scheme ? [{ label: 'All', value: 'ALL' }, { label: 'Direct', value: 'DIRECT' }, { label: 'Sub-agent', value: 'SUB_AGENTS' }] : [
    { label: 'All', value: 'ALL' }, { label: 'Direct', value: 'DIRECT' }, { label: 'Sharing agent', value: 'SHARING' }, { label: 'Credit agent', value: 'CREDIT' }, { label: 'Commission agent', value: 'COMMISSION' },
  ]
}

const AGENT_PARENT_TYPES = ['SHARING', 'CREDIT', 'COMMISSION', 'SUB_AGENTS']

/** The group a link asks for, unless it is an agent-parent group while agents are switched off (then All). */
export function playerParentTypeFor(requested: string, off: readonly AdminModule[] = modulesOffNow()): string {
  return off.includes('agents') && AGENT_PARENT_TYPES.includes(requested) ? 'ALL' : requested
}

/** The list columns agents own: a commission player's Commission and Turnover. */
const AGENT_COLUMNS = ['Commission', 'Turnover']

/** Whether a list column survives the modules switched off: Exposure needs sports or matka, the agent columns agents. */
export function shouldShowColumnForModules(column: string, off: readonly AdminModule[] = modulesOffNow()): boolean {
  if (column === 'Exposure') return !(off.includes('sports') && off.includes('matka'))
  if (AGENT_COLUMNS.includes(column)) return !off.includes('agents')
  return true
}

export interface PlayerListModuleView {
  /** "Agent: X [SCHEME]" under a player, and the agent filter. */
  agentInfo: boolean
  /** "Referred by" under a player. */
  referredBy: boolean
  /** The bonus wallet figure (row and card) and the Special Bonus action. */
  bonus: boolean
  /** The exposure figure (card): sports and matka carry exposure. */
  exposure: boolean
  /** A credit player's chips (agents own them): its Balance as chips and its D / W actions. Off, its plain wallet
      shows and no chip action, as on its profile head. */
  chips: boolean
}

/** What of the list's module-owned detail shows for the modules switched off. */
export function playerListModuleView(off: readonly AdminModule[] = modulesOffNow()): PlayerListModuleView {
  return {
    agentInfo: !off.includes('agents'),
    referredBy: !off.includes('referrals'),
    bonus: !off.includes('bonuses'),
    exposure: shouldShowColumnForModules('Exposure', off),
    chips: !off.includes('agents'),
  }
}

/** The Excel export columns agents own (the player type names agent schemes and credit). */
const AGENT_EXPORT_KEYS = ['turnover', 'commission', 'playerType']

/** Whether an Excel export column (by key) survives the modules switched off. */
export function playerExportKeyOn(key: string, off: readonly AdminModule[] = modulesOffNow()): boolean {
  const view = playerListModuleView(off)
  if (key === 'agent') return view.agentInfo
  if (key === 'bonus') return view.bonus
  if (key === 'exposure') return view.exposure
  if (AGENT_EXPORT_KEYS.includes(key)) return !off.includes('agents')
  return true
}

export type PlayerColumn = 'Player' | 'Status' | 'Balance' | 'Deposits' | 'Withdrawals' | 'P/L'

/** A view of credit players only: a credit agent's own list, or the admin's Credit agent tab. The signed-in
 *  agent's scheme outranks the tab, as the columns always did. */
export function isCreditView(parentType: string, agentScheme?: string) {
  if (agentScheme === 'CREDIT') return true
  if (agentScheme === 'SHARING' || agentScheme === 'COMMISSION') return false
  return parentType === 'CREDIT'
}

/** The list's columns (the row menu makes six or seven). Credit players are on chips (spec 2026-11-02 §2) and have
 *  no cash deposits or withdrawals, so a credit view leaves those out (owner 2026-12-13: no credit reference or
 *  Ref P/L either). Exposure, commission, turnover, last activity and the deposit/withdrawal counts are in the
 *  details drawer. */
export function listColumns(parentType: string, agentScheme?: string): PlayerColumn[] {
  return ['Player', 'Status', 'Balance', ...(isCreditView(parentType, agentScheme) ? [] : ['Deposits', 'Withdrawals'] as const), 'P/L']
}

const CASH_TYPES = ['REGULAR', 'SHARING_AGENT_PLAYER', 'COMMISSION_AGENT_PLAYER']
/** Cash deposits and withdrawals: regular, sharing and commission players (an unknown type shows them). */
export const hasCashFlows = (type?: string | null) => !type || CASH_TYPES.includes(type)
/** Commission and turnover belong to a commission agent's players. */
export const isCommissionPlayer = (type?: string | null) => type === 'COMMISSION_AGENT_PLAYER'

/** Whether a row's player type has the column's figure; otherwise the cell shows a dash. */
export function cellApplies(column: PlayerColumn, type?: string | null) {
  if (column === 'Deposits' || column === 'Withdrawals') return hasCashFlows(type)
  return true
}

export interface PlayerActionContext {
  /** An agent is signed in. */
  isAgent: boolean
  /** players.specialBonus:create (an agent never grants one). */
  canGrantSpecialBonus: boolean
  /** A credit player's chips show (agents on, playerListModuleView().chips). */
  chipsOn: boolean
}

/** The actions a row offers besides View profile, by today's rules: a cash adjustment for an admin, chips (D / W,
 *  while agents are on) for a credit player, a special bonus for an admin with the permission (bonuses on) on a
 *  non-credit player whose bonus eligibility is on (the server refuses the rest), and the remark for an admin. */
export function playerActions(player: Pick<SearchPlayer, 'playerType' | 'bonusAllowed'>, context: PlayerActionContext) {
  const credit = isCreditPlayer(player.playerType)
  return {
    adjustBalance: !credit && !context.isAgent,
    chips: credit && context.chipsOn,
    specialBonus: !context.isAgent && context.canGrantSpecialBonus && !credit && player.bonusAllowed !== false,
    remark: !context.isAgent,
  }
}
