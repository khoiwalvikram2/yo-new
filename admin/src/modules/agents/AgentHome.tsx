import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@apollo/client'
import { IconCoin, IconChartBar, IconRefresh } from '@tabler/icons-react'
import { useAuthStore } from '@/shared/core/authStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { AGENT_DASHBOARD_STATS_QUERY } from '@/lib/graphql/agents'
import { useAgentKPIs } from '@/modules/reporting/hooks'
import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply } from '@/ui/components/DateRangePanel'
import { getDateRangeISOForAgentDashboardPreset, type AgentDashboardDatePreset, type AgentDashboardDateRangeApplyPayload } from '@/shared/utils/agentDashboardDateRange'
import { istDayEnd, istDayOf, istDayStart, istToday } from '@/ui/components/istDate'
import { Card } from '@/ui/components/Card'
import { Disclosure } from '@/ui/components/Disclosure'
import { MenuItem } from '@/ui/components/Menu'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { Tabs } from '@/ui/components/Tabs'
import { Button } from '@/ui/components/Button'
import { Notice } from '@/ui/components/Notice'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import ChipSummary from './components/ChipSummary'
import FinancialSummary from './components/FinancialSummary'
import PerformanceCharts from './components/PerformanceCharts'
import SubAgentPerformance from './components/SubAgentPerformance'
import AgentAlerts from './components/AgentAlerts'
import PlayerQuickView from './components/PlayerQuickView'
import ReportingQuickAccess from './components/ReportingQuickAccess'
import { rawAmount } from './agentHomeModel'
import styles from './AgentHome.module.css'

/* The periods this page knows by name, for the period field. 'lastWeek' and 'lastMonth' are left out on
   purpose: this page's own versions of them are rolling windows (the last 7 and the last 30 days), while the
   field's "Last week" and "Last month" chips are the previous Monday-to-Sunday week and the previous calendar
   month on every page. Left out, those two chips arrive as the days the calendar showed. */
const PERIOD_PRESETS = [
  { value: 'allTime', label: 'All time' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'custom', label: 'Custom' },
]

export default function AgentHome() {
  const navigate = useNavigate()
  const { formatAmount, convertFromWhitelabelCurrency, getWhitelabelBaseCurrencyCode } = useCurrency()
  const agent = useAuthStore(s => s.agent)
  const canCreateSubAgent = !agent || agent.schemeType === 'COMMISSION' || agent.levelIndex == null || (agent.levelIndex as number) < 4

  const initialToday = getDateRangeISOForAgentDashboardPreset('today')
  const [appliedPreset, setAppliedPreset] = useState<AgentDashboardDatePreset>('today')
  const [dateFromIso, setDateFromIso] = useState(initialToday.dateFrom)
  const [dateToIso, setDateToIso] = useState(initialToday.dateTo)
  const [activeTab, setActiveTab] = useState<'overview' | 'financial'>('overview')

  const periodFrom = istDayOf(dateFromIso)
  const periodTo = istDayOf(dateToIso)

  const handlePeriodApply = (p: AgentDashboardDateRangeApplyPayload) => {
    if (p.kind === 'preset') {
      const r = getDateRangeISOForAgentDashboardPreset(p.preset)
      setAppliedPreset(p.preset)
      setDateFromIso(r.dateFrom)
      setDateToIso(r.dateTo)
    } else {
      setAppliedPreset('custom')
      setDateFromIso(p.dateFrom)
      setDateToIso(p.dateTo)
    }
  }

  /* The period field hands back the page's own preset names for All time, Today and Yesterday, and a range
     of IST days for everything else (Last week, Last month, a range picked on the calendar). */
  const handleFieldApply = (payload: DateRangeApply) => {
    if (payload.kind === 'custom') {
      handlePeriodApply({ kind: 'custom', dateFrom: istDayStart(payload.from), dateTo: istDayEnd(payload.to) })
    } else if (payload.preset === 'allTime' || payload.preset === 'today' || payload.preset === 'yesterday') {
      handlePeriodApply({ kind: 'preset', preset: payload.preset })
    }
  }

  const handlePeriodReset = () => {
    const r = getDateRangeISOForAgentDashboardPreset('today')
    setAppliedPreset('today')
    setDateFromIso(r.dateFrom)
    setDateToIso(r.dateTo)
  }

  // Fetch agent Dashboard Stats (players, deposits, etc.) — date filter applies to deposits/withdrawals
  const { data: statsData, loading: statsLoading, error: statsError } = useQuery(AGENT_DASHBOARD_STATS_QUERY, {
    variables: {
      agentId: agent?.id,
      dateFrom: periodFrom || undefined,
      dateTo: periodTo || undefined,
    },
    skip: !agent?.id,
  })

  // Period-based GGR (same source as GGR Trends chart) for Total GGR card
  const { data: kpisData, loading: kpisLoading } = useAgentKPIs({
    dateFrom: periodFrom,
    dateTo: periodTo,
  })
  const periodGGR = kpisData?.agentKPIs?.totalGGR ?? 0

  if (!agent) return <Page maxWidth="wide" className={styles.page}><Notice tone="error" title="Not authenticated">Please log in as an agent to access this dashboard.</Notice></Page>
  const stats = statsData?.agents?.agentDashboardStats
  const isCreditAgent = agent.schemeType === 'CREDIT'
  const isCommissionAgent = agent.schemeType === 'COMMISSION'
  const fmt = (value: number) => formatAmount(convertFromWhitelabelCurrency(value))
  // pendingDeposits / pendingWithdrawals count the requests; the money waiting is in their *Amount fields.
  const awaiting = (count: number | undefined) => `${Number(count ?? 0).toLocaleString()} awaiting approval`
  const metricRows = [
    // The notes that only restated the label (Gross Gaming Revenue, All registered, Incoming / Outgoing funds) are gone.
    { label: 'Total GGR', value: fmt(periodGGR), raw: periodGGR, note: undefined, to: '/reporting/agents/performance' },
    { label: 'Total players', value: stats?.totalPlayers?.toLocaleString() || '0', raw: stats?.totalPlayers || 0, note: undefined, to: '/players' },
    { label: 'Active players', value: stats?.activePlayers24h?.toLocaleString() || '0', raw: stats?.activePlayers24h || 0, note: 'Active in 24h', to: '/reporting/players/activity' },
    { label: 'New players', value: stats?.newPlayersToday?.toLocaleString() || '0', raw: stats?.newPlayersToday || 0, note: 'Today', to: '/reporting/players/activity' },
    { label: 'Total deposits', value: fmt(stats?.totalDeposits ?? 0), raw: stats?.totalDeposits || 0, note: undefined, to: '/reporting/agents/performance' },
    { label: 'Total withdrawals', value: fmt(stats?.totalWithdrawals ?? 0), raw: stats?.totalWithdrawals || 0, note: undefined, to: '/reporting/agents/performance' },
    { label: 'Pending deposits', value: fmt(stats?.pendingDepositsAmount ?? 0), raw: stats?.pendingDepositsAmount || 0, note: awaiting(stats?.pendingDeposits), to: '/players' },
    { label: 'Pending withdrawals', value: fmt(stats?.pendingWithdrawalsAmount ?? 0), raw: stats?.pendingWithdrawalsAmount || 0, note: awaiting(stats?.pendingWithdrawals), to: '/players' },
  ]
  const strip = (label: string, rows: typeof metricRows) => <StatStrip label={label}>{rows.map(m => <Stat key={m.label} variant="bare" label={m.label} value={m.value} note={m.note} />)}</StatStrip>
  const overview = <div className={styles.stack}>
    {/* Four on the strip (the page grammar); the money figures wait under Insights, closed until asked for. */}
    {strip('Players and GGR', metricRows.slice(0, 4))}
    <Disclosure title="Insights" summary="Deposits, withdrawals and pending requests">{strip('Deposits and withdrawals', metricRows.slice(4))}</Disclosure>
    {/* A CREDIT agent's chips (D/W): its figures replace the credit-limit meter, and its alerts carry no credit warnings. */}
    {isCreditAgent && <ChipSummary />}
    {isCreditAgent && <AgentAlerts agentId={agent.id} />}
    <section className={styles.stack} aria-label="Performance analytics">
      <h2>Performance analytics</h2>
      <PerformanceCharts agentId={agent.id} periodFrom={periodFrom} periodTo={periodTo} />
    </section>
  </div>
  // A CREDIT agent settles nothing since 2026-11-02 (spec §6): its money is its chips, and what it owes or is
  // owed is its unsettled P/L. So its financial view is its chips account and the way to its Chips page, not the
  // settlement summary (no settlement due, no last settlement, no share).
  const financial = isCreditAgent ? <div className={styles.stack}><ChipSummary /></div> : <div className={styles.stack}>
    <section className={styles.stack} aria-label="Financial summary"><h2>Financial summary</h2><FinancialSummary agentId={agent.id} periodFrom={periodFrom} periodTo={periodTo} schemeType={agent.schemeType as 'COMMISSION' | 'SHARING'} /></section>
    <Button variant="primary" icon={<IconCoin size={16} />} onClick={() => navigate(isCommissionAgent ? '/commission/overview' : '/settlement/overview')}>View Detailed {isCommissionAgent ? 'Commission' : 'Settlement'} Report</Button>
  </div>
  // Preserved dormant tab definitions: the production page still exposes only Overview and Financial.
  // Keeping these business widgets and destinations does not grant or expose new actions.
  const _tabItems = [
    { key: 'overview', label: 'Overview', children: <div className={styles.stack}>
      {isCreditAgent && <ChipSummary />}
      <div className={styles.kpis}>{metricRows.map((m, i) => <Card key={m.label}><div className={styles.stack}><Stat variant="bare" label={i === 3 ? 'New players today' : m.label} value={i === 0 || i >= 4 ? `${rawAmount(m.raw, '')} ${getWhitelabelBaseCurrencyCode()}` : m.raw} note={m.note} /><Button size="sm" onClick={() => navigate(m.to)}>View report</Button></div></Card>)}</div>
      {isCreditAgent && <AgentAlerts agentId={agent.id} />}
      <PerformanceCharts agentId={agent.id} periodFrom={periodFrom} periodTo={periodTo} />
    </div> },
    { key: 'financial', label: 'Financial', children: financial },
    { key: 'players', label: 'Players', children: <div className={styles.stack}><PlayerQuickView agentId={agent.id} /><div className={styles.actions}><Button variant="primary" onClick={() => navigate('/players')}>Manage All Players</Button><Button onClick={() => navigate('/players/create')}>Create New Player</Button></div></div> },
    { key: 'subagents', label: 'Sub-Agents', children: isCommissionAgent ? <Card title="Manage sub-agents and commission" sub="View hierarchy, create sub-agents, and pay commission from the Commission dashboard."><div className={styles.actions}><Button variant="primary" onClick={() => navigate('/agents')}>View Agents</Button><Button onClick={() => navigate('/commission/overview')}>Sub-Agent Commission</Button>{canCreateSubAgent && <Button onClick={() => navigate('/agent/create')}>Create Sub-Agent</Button>}</div></Card> : <div className={styles.stack}><SubAgentPerformance agentId={agent.id} periodFrom={periodFrom} periodTo={periodTo} /><Button variant="primary" onClick={() => navigate('/agents/hierarchy')}>Manage Hierarchy</Button></div> },
    { key: 'reports', label: 'Reports', children: <ReportingQuickAccess agentId={agent.id} /> },
  ]
  void _tabItems
  // Preserve the original real refresh: a page reload, not an unconnected simulated action.
  const handleRefresh = () => window.location.reload()
  return <Page maxWidth="wide" className={styles.page}>
    <PageHeader title="Agent Dashboard" sub={`Agent workspace · ${agent.username || 'Agent'}`} menu={<MenuItem icon={<IconRefresh size={15} />} onSelect={handleRefresh}>Refresh</MenuItem>} />
    <div className={styles.actions}><DateRangeField label="Period" presets={PERIOD_PRESETS} appliedPreset={appliedPreset} appliedFrom={periodFrom} appliedTo={periodTo} max={istToday()} onApply={handleFieldApply} onReset={handlePeriodReset} /></div>
    {statsError && <Notice tone="error" title="Error loading data">{statsError.message}</Notice>}
    <div className={styles.tabRail}><Tabs value={activeTab} onChange={setActiveTab} label="Agent Dashboard" idPrefix="agent-dashboard" items={[{ value: 'overview', label: 'Overview', icon: <IconChartBar size={16} /> }, { value: 'financial', label: 'Financial', icon: <IconCoin size={16} /> }]} /></div>
    <div role="tabpanel" id={`agent-dashboard-panel-${activeTab}`} aria-labelledby={`agent-dashboard-tab-${activeTab}`} aria-busy={statsLoading || kpisLoading}>{activeTab === 'overview' ? overview : financial}</div>
  </Page>
}
