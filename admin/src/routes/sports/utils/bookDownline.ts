import type { BookEntry, BookViewContext } from './bookCalculator'
import { calculatePLWithCut } from './plCalculator'

// An agent's row in the market book opens its downline (owner 2026-12-14): the agent's own players one by one, and
// each sub-agent as one row rolled up from its whole subtree. Every figure uses the cut of the row the viewer opened
// at the top of the book, so the downline adds up to that row in Gross and in Net: what the viewer keeps of a deep
// player's book is decided by the viewer's own direct child, not by the sub-agent the player sits under.

export type BookScheme = 'COMMISSION' | 'SHARING' | 'CREDIT'

export interface DownlineBookRow {
  key: string
  name: string
  isAgent: boolean
  agentId?: string
  agentScheme?: BookScheme
  agentRate?: number
  playerCount?: number
  userFlags?: unknown
  selections: Array<{ withoutCut: number; withCut: number }>
}

export interface DownlineBookInput {
  /** One list per selection: the players' P/L if that selection wins (calculateSelectionBook's playerEntries). */
  entriesBySelection: readonly (readonly BookEntry[])[]
  /** The agent whose downline is shown. */
  focusAgentId: string
  /** The agent's direct sub-agents, with each one's subtree. */
  downline: BookViewContext
  /** The cut of the top-level row the viewer opened; null is the platform's house side. */
  cutRate: number | null
  /** The agent of a player whose bet carries no agent info, from the player's other bets. */
  agentOfUser?: ReadonlyMap<string, string>
}

export function downlineBookRows({ entriesBySelection, focusAgentId, downline, cutRate, agentOfUser }: DownlineBookInput): DownlineBookRow[] {
  const focus = String(focusAgentId)
  const blank = () => entriesBySelection.map(() => ({ withoutCut: 0, withCut: 0 }))
  const subAgentOf = (agentId: string): string | null => {
    for (const child of downline.directChildAgentIds) {
      if (String(child) === agentId || downline.getDescendantsOf(child).map(String).includes(agentId)) return String(child)
    }
    return null
  }

  const players = new Map<string, DownlineBookRow>()
  const agents = new Map<string, { row: DownlineBookRow; users: Set<string> }>()

  entriesBySelection.forEach((entries, index) => entries.forEach(entry => {
    const userId = String(entry.userId)
    const agentId = entry.agentId ? String(entry.agentId) : agentOfUser?.get(userId)
    if (!agentId) return
    const figure = calculatePLWithCut(entry.netPL, cutRate)

    if (agentId === focus) {
      let row = players.get(userId)
      if (!row) {
        row = { key: `player-${userId}`, name: entry.userName, isAgent: false, userFlags: entry.userFlags, selections: blank() }
        players.set(userId, row)
      }
      row.selections[index].withoutCut += figure.withoutCut
      row.selections[index].withCut += figure.withCut
      return
    }

    const subAgent = subAgentOf(agentId)
    if (!subAgent) return
    let group = agents.get(subAgent)
    if (!group) {
      const info = downline.getAgentInfo?.(subAgent)
      group = {
        row: {
          key: `agent-${subAgent}`,
          agentId: subAgent,
          name: info?.username || (agentId === subAgent ? entry.agentName : undefined) || 'Agent',
          isAgent: true,
          agentScheme: (info?.schemeType as BookScheme | undefined) || (agentId === subAgent ? entry.agentScheme : undefined) || 'COMMISSION',
          agentRate: info?.rate ?? (agentId === subAgent ? entry.agentRate : undefined) ?? 0,
          selections: blank(),
        },
        users: new Set(),
      }
      agents.set(subAgent, group)
    }
    group.users.add(userId)
    group.row.selections[index].withoutCut += figure.withoutCut
    group.row.selections[index].withCut += figure.withCut
  }))

  return [...players.values(), ...[...agents.values()].map(({ row, users }) => ({ ...row, playerCount: users.size }))]
}

/** A bet as the event page loads it: the player, and the player's direct agent when the bet carries it. */
export interface AgentBet { userId?: string | number | null; agentInfo?: { agentId?: string | number | null } | null }

/** Each player's direct agent, from the first of the player's bets that names one. */
export function playerAgents(bets: readonly unknown[]): Map<string, string> {
  const agents = new Map<string, string>()
  for (const item of bets) {
    const bet = item as AgentBet
    if (bet?.userId == null || bet.agentInfo?.agentId == null) continue
    const userId = String(bet.userId)
    if (!agents.has(userId)) agents.set(userId, String(bet.agentInfo.agentId))
  }
  return agents
}

/** The agent and every agent below it. */
function subtreeOf(agentId: string, downline: BookViewContext): Set<string> {
  const ids = new Set([String(agentId)])
  for (const child of downline.directChildAgentIds) {
    ids.add(String(child))
    for (const id of downline.getDescendantsOf(child)) ids.add(String(id))
  }
  return ids
}

/** The bets of the players under the agent: its own players and its whole downline's. */
export function betsUnderAgent<T>(bets: readonly T[], agentId: string, downline: BookViewContext): T[] {
  const subtree = subtreeOf(agentId, downline)
  const agents = playerAgents(bets)
  return bets.filter(item => {
    const bet = item as AgentBet
    const agent = bet?.agentInfo?.agentId != null ? String(bet.agentInfo.agentId) : bet?.userId != null ? agents.get(String(bet.userId)) : undefined
    return agent != null && subtree.has(agent)
  })
}

/** The direct sub-agents with at least one player's bet under them, in the downline's order. */
export function subAgentsWithBets(downline: BookViewContext, agentOfPlayer: ReadonlyMap<string, string>): string[] {
  const betAgents = new Set(agentOfPlayer.values())
  return downline.directChildAgentIds.map(String).filter(child => [child, ...downline.getDescendantsOf(child).map(String)].some(id => betAgents.has(id)))
}
