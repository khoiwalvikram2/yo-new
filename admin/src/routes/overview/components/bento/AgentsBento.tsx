import { Link } from 'react-router-dom'
import { useQuery } from '@apollo/client'
import { DASHBOARD_AGENTS_TAB_QUERY } from '../../graphql'
import { useDashboardStore } from '@/state/dashboardStore'
import { filterProductsOn, useModulesOff } from '@/shared/core/moduleAccessStore'
import { CHIP_DOWNLINE_QUERY, CHIP_READ_OPTIONS, type ChipDownlineData, type ChipDownlineVariables } from '@/modules/chips'
import { EmptyState } from '@/ui/components/EmptyState'
import { LoadingState } from '@/ui/components/LoadingState'
import { Notice } from '@/ui/components/Notice'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON } from '@/ui/duotone/meanings'
import { count, plural, useWholeMoney } from '../insightFormat'
import { fillOf, shareText } from './bentoModel'
import { Big, Fill, RankRow, Stack, Tile } from './parts'
import s from './bento.module.css'

/* The Agents tab as Bento tiles (the owner's mockup of 2026-12-16, vers.js v3Agents), on Query.dashboardAgentsTab:
   the network, the players under agents, commission and settlement, the top agents by their players' GGR, and the
   root credit agents on chips (Query.agents.chipDownline). */

interface AgentsTabData {
  network: { total: number; active: number; suspended: number; sharing: number; commission: number; credit: number; playersUnderAgents: number; directPlayers: number }
  commissionTotal: number
  commissionByDomain: Array<{ domain: string; amount: number }>
  agentsWithBalance: number
  settlementsPosted: number
  settlementsAmount: number
  leaderboard: Array<{ agentId: string; username: string | null; scheme: string; status: string; ggr: number }>
}

const DOMAIN: Record<string, string> = { casino: 'Casino', sports: 'Sports', matka: 'Matka' }
/** The root credit agents a tile lists: the first page of the whitelabel's own chip downline. */
const CREDIT_AGENT_ROWS = 5

const agentName = (username: string | null, id: string) => username ?? id.slice(0, 8)

/** "128 active · 1 suspended · 2 inactive": suspended is SUSPENDED or BLOCKED; the rest of the non-active agents are
 *  INACTIVE (read-only). */
function agentStatusNote(n: { total: number; active: number; suspended: number }): string {
  const inactive = Math.max(0, n.total - n.active - n.suspended)
  return [`${count(n.active)} active`, `${count(n.suspended)} suspended`, ...(inactive > 0 ? [`${count(inactive)} inactive`] : [])].join(' · ')
}

export function AgentsBento() {
  const { getDateRangeForQuery } = useDashboardStore()
  const money = useWholeMoney()
  // A switched-off product has no part in the commission line (owner 2026-12-10); the total stays the server's.
  const modulesOff = useModulesOff()
  const { data, error } = useQuery(DASHBOARD_AGENTS_TAB_QUERY, {
    variables: { dateRange: getDateRangeForQuery() },
    pollInterval: 120000,
    errorPolicy: 'all',
  })
  if (error && !data) return <Notice tone="error" title="Agent analytics unavailable">{error.message}</Notice>
  const d: AgentsTabData | undefined = data?.dashboardAgentsTab
  if (!d) return <LoadingState height={520} label="Loading agent analytics" />
  const n = d.network
  if (n.total === 0) {
    return (
      <EmptyState
        icon={<DuoIcon name={DASH_ICON.agents} size={22} />}
        title="No agents yet"
        description="Agents bring in players and earn a commission or a share. Once you add one, their network, commission and leaderboard show here."
      />
    )
  }

  const domainsOn = new Set(filterProductsOn(d.commissionByDomain.map((row) => row.domain), modulesOff))
  const split = d.commissionByDomain.filter((row) => domainsOn.has(row.domain)).map((row) => `${DOMAIN[row.domain.toLowerCase()] ?? row.domain} ${shareText(row.amount, d.commissionTotal)}`).join(' · ')
  const allPlayers = n.playersUnderAgents + n.directPlayers
  const board = [...d.leaderboard].sort((a, b) => b.ggr - a.ggr).slice(0, 5)
  const max = Math.max(0, ...board.map((row) => Math.abs(row.ggr)))

  return (
    <div className={s.bento}>
      <Tile size="w3" icon="agents" label="Agents" drill={{ kind: 'agents', title: 'All agents' }}>
        <Big value={count(n.total)} sub={agentStatusNote(n)} />
        <Stack small label="Agents by scheme" parts={[
          { label: 'Sharing', value: n.sharing, tone: 't1' },
          { label: 'Commission', value: n.commission, tone: 't2' },
          { label: 'Credit', value: n.credit, tone: 'grey' },
        ]} />
      </Tile>
      <Tile size="w3" icon="players" label="Their players" drill={{ kind: 'players', arg: 'agent:any', title: 'Players under agents' }}>
        <Big value={count(n.playersUnderAgents)} sub={`${shareText(n.playersUnderAgents, allPlayers)} of all players`} />
        <Fill part={n.playersUnderAgents} whole={allPlayers} />
      </Tile>
      <Tile size="w3" icon="commission" label="Commission">
        <Big value={money(d.commissionTotal)} sub={d.commissionTotal > 0 && split ? split : 'Nothing posted to agent ledgers in this period'} />
      </Tile>
      <Tile size="w3" icon="settle" label="Settled">
        <Big value={money(d.settlementsAmount)} sub={`${d.settlementsPosted ? plural(d.settlementsPosted, 'settlement') : 'None posted'} · ${count(d.agentsWithBalance)} with a balance`} />
      </Tile>

      <Tile size="w6h2" icon="rank" label="Top agents by GGR">
        {board.length === 0 ? <span className={s.sub}>No agents yet.</span> : (
          <ul className={s.rows}>
            {board.map((row, i) => (
              <RankRow
                key={row.agentId}
                rank={i + 1}
                name={<Link className={s.link} to={`/agents/${row.agentId}`}>{agentName(row.username, row.agentId)}</Link>}
                note={`${row.scheme.toLowerCase()}${row.status !== 'ACTIVE' ? ` · ${row.status.toLowerCase()}` : ''}`}
                bar={{ fill: fillOf(Math.abs(row.ggr), max), loss: row.ggr < 0 }}
                value={money(row.ggr)}
              />
            ))}
          </ul>
        )}
      </Tile>

      {/* Only where credit agents exist: the chips reads are asked for nothing otherwise. */}
      {n.credit > 0 ? <CreditAgents /> : null}
    </div>
  )
}

/** The root CREDIT agents on chips (spec 2026-11-02 §2): each one's own chips, and its exposure. */
function CreditAgents() {
  const money = useWholeMoney()
  const { data, loading, error } = useQuery<ChipDownlineData, ChipDownlineVariables>(CHIP_DOWNLINE_QUERY, {
    ...CHIP_READ_OPTIONS,
    variables: { parentAgentId: null, query: null, accountType: 'AGENT', offset: 0, limit: CREDIT_AGENT_ROWS },
    pollInterval: 120000,
  })
  const downline = data?.agents?.chipDownline ?? null
  const rows = downline?.items ?? []
  return (
    <Tile size="w6h2" icon="credit" label="Credit agents" busy={loading && !downline} right={<span className={s.quiet}>{downline ? `Now · ${plural(downline.total, 'root agent')}` : 'Now · on chips'}</span>}>
      {error && !downline ? <span className={s.sub}>Credit agents could not be loaded: {error.message}</span>
        : rows.length === 0 ? <span className={s.sub}>No root credit agents yet.</span> : (
          <ul className={s.rows}>
            {rows.map((row, i) => (
              <RankRow
                key={row.id}
                rank={i + 1}
                name={<Link className={s.link} to={`/agents/${row.id}`}>{row.username}</Link>}
                note={row.status && row.status !== 'ACTIVE' ? row.status.toLowerCase() : `exposure ${money(row.exposure)}`}
                value={money(row.balance)}
              />
            ))}
          </ul>
        )}
    </Tile>
  )
}
