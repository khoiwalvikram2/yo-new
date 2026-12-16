import { useQuery, type ApolloError } from '@apollo/client'
import {
  DASHBOARD_AGENTS_TAB_QUERY,
  DASHBOARD_INSIGHTS_QUERY,
  DASHBOARD_OPERATIONS_QUERY,
  DASHBOARD_PACE_QUERY,
  DASHBOARD_WHITELABELS_QUERY,
  EXPOSURE_BY_MARKET_QUERY,
  REALTIME_SNAPSHOT_QUERY,
} from '../graphql'
import type { OverviewGates } from './overviewGates'
import type { Bucket, Pace } from './paceModel'

/** One block's answer: its data once in, whether it is still on its first answer, and why it has none. */
export interface Part<T> {
  data: T | undefined
  loading: boolean
  error: ApolloError | undefined
}

export interface Operations {
  pendingDepositRequests: number
  pendingDepositAmount: number | null
  pendingWithdrawalRequests: number
  pendingWithdrawalAmount: number | null
  pendingPayoutAccounts: number
  oldestPendingWithdrawalAt: string | null
  oldestPendingDepositAt: string | null
  onlineNow: number
  staleSportsBets: number
  staleSportsEvents: number
  staleSportsHours: number
  stuckCasinoRounds: number
  casinoStuckMinutes: number
  overdueMatkaBets: number
  overdueMatkaMarkets: number
  money: boolean
  leftOut: string[] | null
}

export interface Realtime {
  at: string
  activeBets: number
  depositsLastHour: number | null
  withdrawalsLastHour: number | null
  money: boolean
}

export interface RiskEvent {
  key: string
  product: string
  label: string
  detail: string | null
  startsAt: string | null
  exposure: number
  bets: number
  players: number
}

export interface BigBet {
  id: string
  product: string
  userId: number
  username: string
  label: string
  amount: number
  outcome: string
}

export interface TopWinner {
  userId: number
  username: string
  profit: number
  bets: number
}

export interface Insights {
  openExposure: number
  riskEvents: RiskEvent[]
  bigBets: BigBet[]
  topWinners: TopWinner[]
}

export interface Exposure {
  markets: { key: string; product: string; label: string; amount: number }[]
}

export interface AgentRow {
  agentId: string
  username: string
  scheme: string
  players: number
  activePlayers: number
  turnover: number
  ggr: number
  commission: number
}

export interface Agents {
  network: { active: number; playersUnderAgents: number }
  commissionTotal: number
  leaderboard: AgentRow[]
}

export interface WhitelabelRow {
  id: string
  name: string
  currency: string
  ngr: number
  ggr: number
  turnover: number
  ngrPrevious: number
  activePlayers: number
  pendingWithdrawals: number
  pendingWithdrawalAmount: number
}

export interface Whitelabels {
  currency: string
  leftOut: string[]
  rows: WhitelabelRow[]
}

export interface OverviewData {
  pace: Part<Pace>
  ops: Part<Operations>
  realtime: Part<Realtime>
  insights: Part<Insights>
  exposure: Part<Exposure>
  agents: Part<Agents>
  whitelabels: Part<Whitelabels>
  /** "All whitelabels": every whitelabel any answer left out, each once. */
  leftOut: string[]
}

const POLL = 60_000

function part<T>(q: { data?: Record<string, unknown>; loading: boolean; error?: ApolloError }, field: string): Part<T> {
  const data = (q.data?.[field] ?? undefined) as T | undefined
  return { data, loading: q.loading && data === undefined, error: data === undefined ? q.error : undefined }
}

/**
 * Every query the new Overview reads, each skipped when no block the viewer sees needs it, so a role without money
 * rights never asks for money. The live parts (queue, activity, risk) and the period's pace poll every minute; each
 * block gets its own answer, so one failing query does not blank the others.
 */
export function useOverviewData(dateRange: { dateFrom: string; dateTo: string }, bucket: Bucket, gates: OverviewGates): OverviewData {
  const opts = { errorPolicy: 'all' as const, pollInterval: POLL }
  const paceQ = useQuery(DASHBOARD_PACE_QUERY, {
    ...opts,
    variables: { dateRange, bucket },
    skip: !(gates.revenue || gates.cash || gates.players || gates.products),
  })
  const opsQ = useQuery(DASHBOARD_OPERATIONS_QUERY, { ...opts, variables: { dateRange } })
  const realtimeQ = useQuery(REALTIME_SNAPSHOT_QUERY, opts)
  const insightsQ = useQuery(DASHBOARD_INSIGHTS_QUERY, { ...opts, variables: { dateRange }, skip: !(gates.risk || gates.bets) })
  const exposureQ = useQuery(EXPOSURE_BY_MARKET_QUERY, { ...opts, skip: !gates.risk })
  const agentsQ = useQuery(DASHBOARD_AGENTS_TAB_QUERY, { errorPolicy: 'all', variables: { dateRange }, skip: !gates.agents })
  const wlQ = useQuery(DASHBOARD_WHITELABELS_QUERY, { errorPolicy: 'all', variables: { dateRange }, skip: !gates.whitelabels })

  const pace = part<Pace>(paceQ, 'dashboardPace')
  const ops = part<Operations>(opsQ, 'dashboardOperations')
  const whitelabels = part<Whitelabels>(wlQ, 'dashboardWhitelabels')
  return {
    pace,
    ops,
    realtime: part<Realtime>(realtimeQ, 'realtimeSnapshot'),
    insights: part<Insights>(insightsQ, 'dashboardInsights'),
    exposure: part<Exposure>(exposureQ, 'exposureByMarket'),
    agents: part<Agents>(agentsQ, 'dashboardAgentsTab'),
    whitelabels,
    leftOut: [...new Set([pace.data?.leftOut, ops.data?.leftOut, whitelabels.data?.leftOut].flatMap((l) => l ?? []))],
  }
}
