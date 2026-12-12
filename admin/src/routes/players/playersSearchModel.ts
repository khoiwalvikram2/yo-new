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
export function playerTabOptions(scheme?: string, off: readonly AdminModule[] = modulesOffNow()) {
  // Agents switched off for the whitelabel (owner 2026-12-10): no agent-parent groups.
  if (off.includes('agents')) return scheme ? [] : [{ label: 'All Players', value: 'ALL' }, { label: 'Direct Players', value: 'DIRECT' }]
  return scheme === 'COMMISSION' ? [] : scheme ? [{ label: 'All Players', value: 'ALL' }, { label: 'Direct Players', value: 'DIRECT' }, { label: 'Sub-Agent Players', value: 'SUB_AGENTS' }] : [
    { label: 'All Players', value: 'ALL' }, { label: 'Direct Players', value: 'DIRECT' }, { label: 'Sharing Agent Players', value: 'SHARING' }, { label: 'Credit Agent Players', value: 'CREDIT' }, { label: 'Commission Agent Players', value: 'COMMISSION' },
  ]
}

const AGENT_PARENT_TYPES = ['SHARING', 'CREDIT', 'COMMISSION', 'SUB_AGENTS']

/** The group a link asks for, unless it is an agent-parent group while agents are switched off (then All). */
export function playerParentTypeFor(requested: string, off: readonly AdminModule[] = modulesOffNow()): string {
  return off.includes('agents') && AGENT_PARENT_TYPES.includes(requested) ? 'ALL' : requested
}

/** The list columns agents own: a commission player's Commission and Turnover, a credit player's chips Credit Ref and Ref P/L. */
const AGENT_COLUMNS = ['Commission', 'Turnover', 'Credit Ref', 'Ref P/L']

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
  /** A credit player's chips (agents own them): its Balance as chips and its D / W / CR actions. Off, its plain wallet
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
const AGENT_EXPORT_KEYS = ['turnover', 'commission', 'creditReference', 'refPnl', 'playerType']

/** Whether an Excel export column (by key) survives the modules switched off. */
export function playerExportKeyOn(key: string, off: readonly AdminModule[] = modulesOffNow()): boolean {
  const view = playerListModuleView(off)
  if (key === 'agent') return view.agentInfo
  if (key === 'bonus') return view.bonus
  if (key === 'exposure') return view.exposure
  if (AGENT_EXPORT_KEYS.includes(key)) return !off.includes('agents')
  return true
}
  // Get all possible column headers. A credit player is on chips (spec 2026-11-02 §2): its Balance is its chips,
  // with its Credit Ref and Ref P/L beside it (the old Credit limit/used and Settlement columns are gone).
  export const getAllHeaders = () => {
    return [
      'Player',
      'Status',
      'Balance',
      'Credit Ref',
      'Ref P/L',
      'Deposits/Withdrawals',
      'Performance',
      'Commission',
      'Turnover',
      'Exposure',
      'Last Activity',
      'Actions'
    ]
  }

  // Determine which columns to show based on logged-in agent's scheme type or parentType (selected tab)
  export const shouldShowColumnForParentType = (column: string, parentType: string, loggedInAgentSchemeType?: string) => {
    // Priority 1: If logged-in agent has a scheme type, use it to determine columns
    if (loggedInAgentSchemeType) {
      switch (loggedInAgentSchemeType) {
        case 'SHARING':
          // SHARING Agent: Balance, Deposits/Withdrawals, Performance, Exposure
          return ['Player', 'Status', 'Balance', 'Deposits/Withdrawals', 'Performance', 'Exposure', 'Last Activity', 'Actions'].includes(column)
        
        case 'CREDIT':
          // CREDIT Agent: its players' chips (Balance, Credit Ref, Ref P/L), Performance, Exposure
          return ['Player', 'Status', 'Balance', 'Credit Ref', 'Ref P/L', 'Performance', 'Exposure', 'Last Activity', 'Actions'].includes(column)
        
        case 'COMMISSION':
          // COMMISSION Agent: Balance, Deposits/Withdrawals, Performance, Commission, Turnover, Exposure
          return ['Player', 'Status', 'Balance', 'Deposits/Withdrawals', 'Performance', 'Commission', 'Turnover', 'Exposure', 'Last Activity', 'Actions'].includes(column)
        
        default:
          // Unknown scheme type, fall through to parentType logic
          break
      }
    }

    // Priority 2: For 'ALL' tab, show all columns (mixed player types)
    if (parentType === 'ALL') {
      return true
    }

    // Priority 3: For specific tabs, show only relevant columns
    switch (parentType) {
      case 'DIRECT':
        // DIRECT players: REGULAR or WHITELABEL_CREDIT
        // Balance for both (a whitelabel credit player's is its chips), Credit Ref and Ref P/L (WHITELABEL_CREDIT), Deposits/Withdrawals (REGULAR), Performance, Exposure, Last Activity
        return ['Player', 'Status', 'Balance', 'Credit Ref', 'Ref P/L', 'Deposits/Withdrawals', 'Performance', 'Exposure', 'Last Activity', 'Actions'].includes(column)
      
      case 'SHARING':
        // SHARING_AGENT_PLAYER: Balance, Deposits/Withdrawals, Performance, Exposure, Last Activity
        return ['Player', 'Status', 'Balance', 'Deposits/Withdrawals', 'Performance', 'Exposure', 'Last Activity', 'Actions'].includes(column)
      
      case 'CREDIT':
        // AGENT_CREDIT: chips (Balance, Credit Ref, Ref P/L), Performance, Exposure, Last Activity (NO Deposits/Withdrawals)
        return ['Player', 'Status', 'Balance', 'Credit Ref', 'Ref P/L', 'Performance', 'Exposure', 'Last Activity', 'Actions'].includes(column)
      
      case 'COMMISSION':
        // COMMISSION_AGENT_PLAYER: Balance, Deposits/Withdrawals, Performance, Commission, Turnover, Last Activity
        return ['Player', 'Status', 'Balance', 'Deposits/Withdrawals', 'Performance', 'Commission', 'Turnover', 'Exposure', 'Last Activity', 'Actions'].includes(column)
      
      case 'SUB_AGENTS':
        // Sub-agents' players: depends on agent scheme type, but show all for flexibility
        return true
      
      default:
        return true
    }
  }

  // Determine which columns to show for a specific player (for conditional rendering within rows)
  export const shouldShowColumnForPlayer = (column: string, playerType: string | undefined) => {
    if (!playerType) return true // Show all for unknown types
    
    switch (column) {
      case 'Balance':
        // Every player: the cash wallet, or a credit player's chips
        return true

      case 'Credit Ref':
        // Show only for AGENT_CREDIT, WHITELABEL_CREDIT
        return playerType === 'AGENT_CREDIT' || playerType === 'WHITELABEL_CREDIT'

      case 'Ref P/L':
        // Show only for AGENT_CREDIT, WHITELABEL_CREDIT
        return playerType === 'AGENT_CREDIT' || playerType === 'WHITELABEL_CREDIT'
      
      case 'Deposits/Withdrawals':
        // Show for REGULAR, SHARING_AGENT_PLAYER, COMMISSION_AGENT_PLAYER
        // Hide for AGENT_CREDIT, WHITELABEL_CREDIT
        return playerType === 'REGULAR' || playerType === 'SHARING_AGENT_PLAYER' || playerType === 'COMMISSION_AGENT_PLAYER'
      
      case 'Performance':
        // Show for all player types (REGULAR, SHARING_AGENT_PLAYER, AGENT_CREDIT, WHITELABEL_CREDIT, COMMISSION_AGENT_PLAYER)
        return true
      
      case 'Commission':
        // Show only for COMMISSION_AGENT_PLAYER
        return playerType === 'COMMISSION_AGENT_PLAYER'
      
      case 'Turnover':
        // Show only for COMMISSION_AGENT_PLAYER
        return playerType === 'COMMISSION_AGENT_PLAYER'
      
      default:
        return true // Show all other columns for all types
    }
  }
