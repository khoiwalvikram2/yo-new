import { useCallback } from 'react'
import { useApolloClient } from '@apollo/client'
import { AGENT_DESCENDANT_IDS_QUERY, AGENT_DOWNLINE_FOR_BOOK_QUERY } from '@/lib/graphql/agents'
import type { BookViewContext } from '../../utils/bookCalculator'

/** Loads an agent's direct sub-agents and each one's subtree, for the market book's downline rows. */
export type DownlineLoader = (agentId: string) => Promise<BookViewContext>

interface DownlineRate { domain?: string | null; rate?: number | null }
interface DownlineAgent {
  id: string
  username?: string | null
  schemeType?: string | null
  sharingRates?: DownlineRate[] | null
  commissionRates?: DownlineRate[] | null
}

/** The sports rate the book tags an agent with: its commission rate under COMMISSION, else its sharing rate. */
function sportsRate(agent: DownlineAgent): number | null {
  const rates = agent.schemeType === 'COMMISSION' ? agent.commissionRates : agent.sharingRates
  const rate = rates?.find(item => item?.domain === 'sports')?.rate
  return typeof rate === 'number' ? rate : null
}

export function useDownlineLoader(): DownlineLoader {
  const client = useApolloClient()
  return useCallback(async (agentId: string) => {
    const tree = await client.query<{ agents?: { agentTree?: DownlineAgent[] | null } | null }>({
      query: AGENT_DOWNLINE_FOR_BOOK_QUERY,
      variables: { rootId: agentId },
      fetchPolicy: 'network-only',
    })
    if (tree.errors?.length) throw new Error(tree.errors[0].message)
    const children = tree.data?.agents?.agentTree ?? []
    const subtrees = await Promise.all(children.map(child => client.query<{ agents?: { agentDescendantIds?: string[] | null } | null }>({
      query: AGENT_DESCENDANT_IDS_QUERY,
      variables: { agentId: child.id },
    })))
    const descendants = new Map(children.map((child, index) => [String(child.id), (subtrees[index]?.data?.agents?.agentDescendantIds ?? [child.id]).map(String)]))
    const info = new Map(children.map(child => [String(child.id), { username: child.username ?? null, schemeType: child.schemeType || 'COMMISSION', rate: sportsRate(child) }]))
    return {
      directChildAgentIds: children.map(child => String(child.id)),
      getDescendantsOf: (id: string) => descendants.get(String(id)) ?? [String(id)],
      getAgentInfo: (id: string) => info.get(String(id)) ?? null,
    }
  }, [client])
}
