import type { Player, PlayerListStats } from '@/shared/types/player'
import type { ChipAccount } from '@/lib/graphql/chips'
export interface SearchPlayerStats extends PlayerListStats { manualDepositCount?: number | null; manualWithdrawalCount?: number | null }
/** A list row; a credit player also carries its chips account (spec 2026-11-02 §7: Player.chips, batch-resolved). */
export interface SearchPlayer extends Omit<Player, 'stats'> { stats?: SearchPlayerStats; chips?: ChipAccount | null }
export interface StatsRow { playerId: string; stats?: SearchPlayerStats }
export const EMPTY_PLAYERS: SearchPlayer[] = []
export function playerQueryScope(parentType: string, isAgent: boolean) {
  return { parentType: isAgent || parentType === 'ALL' ? undefined : parentType, onlyDirect: isAgent ? parentType === 'DIRECT' ? true : parentType === 'SUB_AGENTS' ? false : undefined : undefined }
}
export const isCreditPlayer = (type?: string | null) => type?.toUpperCase().trim() === 'AGENT_CREDIT' || type?.toUpperCase().trim() === 'WHITELABEL_CREDIT'
/** The player-type views, as segmented tabs. A commission agent's players are one list, so it gets none. */
export function playerTabOptions(scheme?: string) {
  return scheme === 'COMMISSION' ? [] : scheme ? [{ label: 'All', value: 'ALL' }, { label: 'Direct', value: 'DIRECT' }, { label: 'Sub-agent', value: 'SUB_AGENTS' }] : [
    { label: 'All', value: 'ALL' }, { label: 'Direct', value: 'DIRECT' }, { label: 'Sharing agent', value: 'SHARING' }, { label: 'Credit agent', value: 'CREDIT' }, { label: 'Commission agent', value: 'COMMISSION' },
  ]
}

export type PlayerColumn = 'Player' | 'Status' | 'Balance' | 'Deposits' | 'Withdrawals' | 'Credit ref' | 'Ref P/L' | 'P/L'

/** A view of credit players only: a credit agent's own list, or the admin's Credit agent tab. The signed-in
 *  agent's scheme outranks the tab, as the columns always did. */
export function isCreditView(parentType: string, agentScheme?: string) {
  if (agentScheme === 'CREDIT') return true
  if (agentScheme === 'SHARING' || agentScheme === 'COMMISSION') return false
  return parentType === 'CREDIT'
}

/** The list's columns (the row menu makes seven). Credit players are on chips (spec 2026-11-02 §2) and have no
 *  cash deposits or withdrawals, so a credit view shows their credit reference and Ref P/L in those places; a
 *  mixed view shows the cash figures, and a credit row's reference sits in its details. Exposure, commission,
 *  turnover, last activity and the deposit/withdrawal counts are in the details drawer. */
export function listColumns(parentType: string, agentScheme?: string): PlayerColumn[] {
  return ['Player', 'Status', 'Balance', ...(isCreditView(parentType, agentScheme) ? ['Credit ref', 'Ref P/L'] as const : ['Deposits', 'Withdrawals'] as const), 'P/L']
}

const CASH_TYPES = ['REGULAR', 'SHARING_AGENT_PLAYER', 'COMMISSION_AGENT_PLAYER']
/** Cash deposits and withdrawals: regular, sharing and commission players (an unknown type shows them). */
export const hasCashFlows = (type?: string | null) => !type || CASH_TYPES.includes(type)
/** Commission and turnover belong to a commission agent's players. */
export const isCommissionPlayer = (type?: string | null) => type === 'COMMISSION_AGENT_PLAYER'

/** Whether a row's player type has the column's figure; otherwise the cell shows a dash. */
export function cellApplies(column: PlayerColumn, type?: string | null) {
  if (column === 'Deposits' || column === 'Withdrawals') return hasCashFlows(type)
  if (column === 'Credit ref' || column === 'Ref P/L') return isCreditPlayer(type)
  return true
}

export interface PlayerActionContext {
  /** An agent is signed in. */
  isAgent: boolean
  /** players.specialBonus:create (an agent never grants one). */
  canGrantSpecialBonus: boolean
}

/** The actions a row offers besides View profile, by today's rules: a cash adjustment for an admin, chips (D / W /
 *  CR) for a credit player, a special bonus for an admin with the permission on a non-credit player whose bonus
 *  eligibility is on (the server refuses the rest), and the remark for an admin. */
export function playerActions(player: Pick<SearchPlayer, 'playerType' | 'bonusAllowed'>, context: PlayerActionContext) {
  const credit = isCreditPlayer(player.playerType)
  return {
    adjustBalance: !credit && !context.isAgent,
    chips: credit,
    specialBonus: !context.isAgent && context.canGrantSpecialBonus && !credit && player.bonusAllowed !== false,
    remark: !context.isAgent,
  }
}
