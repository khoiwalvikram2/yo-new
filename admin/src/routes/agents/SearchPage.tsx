import { useCallback, useMemo, useState, useEffect } from 'react'
import { useQuery, useMutation, useLazyQuery, useApolloClient } from '@apollo/client'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { IconPlus, IconDownload, IconDots } from '@tabler/icons-react'
import { AGENTS_PAGE_QUERY, AGENTS_STATS_QUERY, AGENTS_FOR_SELECTOR_QUERY, UPDATE_AGENT_STATUS_MUTATION } from '@/lib/graphql/agents'
import { SETTLE_AGENT_MUTATION, PENDING_SETTLEMENTS_QUERY } from '@/lib/graphql/settlements'
import { exportAgentsToExcel, loadAgentsForExport } from './utils/exportAgents'
import { SettlementModal } from '../settlements/components/SettlementModal'
import { CommissionCyclePayDialog } from '../commission/components/CommissionCyclePayDialog'
import { hasPendingAmount, sharingSettlePeriod, type PendingSettlement } from '../settlement/settlementModel'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useAuthStore } from '@/shared/core/authStore'
import { useSearch } from '@/shared/hooks/useSearch'
import { useSearchParamUpdates } from '@/shared/hooks/useSearchParamUpdates'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { notify } from '@/shared/services/notification'
import { StatsCards } from './components/StatsCards'
import { useAgentSchemeCounts } from './components/agentOverview'
import { FiltersBar } from './components/FiltersBar'
import { AGENTS_CHIPS_QUERY, chipsById, type AgentsChipsData } from './components/agentChips'
import {
  CHIP_READ_OPTIONS,
  ChipActions,
  ChipTransferModal,
  CreditReferenceModal,
  isDirectParent,
  useChipActor,
  type ChipAccount,
} from '@/modules/chips'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Card } from '@/ui/components/Card'
import { Button } from '@/ui/components/Button'
import { IconButton } from '@/ui/components/IconButton'
import { buttonClassName } from '@/ui/components/buttonClassName'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { Pagination } from '@/ui/components/Pagination'
import { Tabs } from '@/ui/components/Tabs'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/ui/components/Menu'
import { LoadingState } from '@/ui/components/LoadingState'
import { EmptyState } from '@/ui/components/EmptyState'
import { Notice } from '@/ui/components/Notice'
import { toast } from '@/ui/components/toast'
import { AgentTreeView } from './components/AgentTreeView'
import { agentRowCells, agentStatusLabel } from './components/agentRowCells'
import { agentLevelNames, agentPrimaryAction, agentRowMoneyActions, type AgentsPageData, type AgentListRow, type AgentListStats, type AgentSettlementSelection } from './components/agentsSearchModel'
import styles from './SearchPage.module.css'

const AGENT_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'] as const
type ChipDialog = { kind: 'deposit' | 'withdraw' | 'creditReference'; account: ChipAccount }

export default function AgentsSearchPage() {
  return <RBACGuard required={[{ domain: 'agents.list', actions: ['view'] }]} bypassForAgents><AgentsSearchContent /></RBACGuard>
}
function AgentsSearchContent() {
  const { formatAmount } = useCurrency();
  const eyebrow = usePageEyebrow();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Auth state for role-based behavior
  const agent = useAuthStore((s) => s.agent);
  const roles = useAuthStore((s) => s.roles) ?? [];
  const isAgentLoggedIn = !!agent;
  const isWhitelabelAdmin = roles.some(
    (r: string) =>
      r === 'Whitelabel Admin' ||
      (r && (r.toLowerCase() === 'whitelabel_admin' || r.toLowerCase().includes('whitelabel'))),
  );
  const agentSchemeType = agent?.schemeType;
  const canCreateSubAgent = !agent || agent.schemeType === 'COMMISSION' || agent.levelIndex == null || agent.levelIndex < 4;

  const AGENTS_SCHEME_TYPE_KEY = 'agents-list-scheme-type';

  // Get initial schemeType: URL > persisted type > default. So selected type (e.g. Commission) stays when reopening list.
  const getInitialSchemeType = (): string => {
    if (isAgentLoggedIn && agentSchemeType) {
      return agentSchemeType; // Agents only see their own scheme type
    }
    const fromUrl = searchParams.get('type');
    if (fromUrl && ['SHARING', 'CREDIT', 'COMMISSION'].includes(fromUrl)) return fromUrl;
    if (typeof window !== 'undefined') {
      const stored = window.sessionStorage.getItem(AGENTS_SCHEME_TYPE_KEY);
      if (stored && ['SHARING', 'CREDIT', 'COMMISSION'].includes(stored)) return stored;
    }
    return 'COMMISSION';
  };

  const initialSchemeType = getInitialSchemeType();

  // A link may carry the search (?search=, the global search's "See all Agents").
  const { query, setQuery, debouncedQuery } = useSearch({ minLength: 2, initialQuery: searchParams.get('search') ?? '' });
  useSearchParamUpdates(setQuery);
  const [mainLoaded, setMainLoaded] = useState(false);
  const [secondaryReady, setSecondaryReady] = useState(false);

  useEffect(() => {
    if (!mainLoaded) return;
    const t = setTimeout(() => setSecondaryReady(true), 300);
    return () => clearTimeout(t);
  }, [mainLoaded]);

  const [schemeType, setSchemeType] = useState(initialSchemeType);
  const [status, setStatus] = useState("");

  // A later link to this list can name a scheme (?type=, the global search's "See all Agents" names its matches'
  // scheme, B005). The page is still mounted, so the initial scheme above never runs again; follow the link as a
  // scheme tab would. The page's own writes of ?type= carry the scheme it already shows.
  const followSchemeLink = useCallback((value: string) => {
    if (!isAgentLoggedIn && ['SHARING', 'CREDIT', 'COMMISSION'].includes(value)) setSchemeType(value);
  }, [isAgentLoggedIn]);
  useSearchParamUpdates(followSchemeLink, 'type');

  // Sync schemeType with agent's scheme type when agent is logged in
  useEffect(() => {
    if (isAgentLoggedIn && agentSchemeType) {
      setSchemeType(agentSchemeType);
    }
  }, [isAgentLoggedIn, agentSchemeType]);

  // When opening agents list with no type in URL but we have a persisted type (or default COMMISSION), sync URL so it always reflects selection.
  // The rest of the query string stays: a "See all" link's ?search= is the term the box opened with, so a refresh or Back restores it.
  useEffect(() => {
    if (isAgentLoggedIn) return;
    if (!searchParams.get('type')) {
      setSearchParams((params) => {
        const next = new URLSearchParams(params);
        next.set('type', initialSchemeType);
        return next;
      }, { replace: true });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update URL and persist selected type so agents list always opens with this type (only for admin)
  const handleSchemeTypeChange = (value: string) => {
    if (!isAgentLoggedIn) {
      setSchemeType(value);
      setSearchParams({ type: value });
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(AGENTS_SCHEME_TYPE_KEY, value);
      }
    }
  };

  // Show selector only for admin (not for agents)
  const showSchemeSelector = !isAgentLoggedIn;
  const schemeCounts = useAgentSchemeCounts(!showSchemeSelector || !mainLoaded);

  // For agents: don't set selectedParentAgentId in filter (keep undefined)
  // But we'll use logged-in agent's ID in the query to fetch sub-agents
  // For admins: start with undefined to show all agents
  const [selectedParentAgentId, setSelectedParentAgentId] = useState<string | undefined>(undefined);

  // Don't initialize breadcrumb with logged-in agent - only show when navigating to sub-agents
  const [breadcrumb, setBreadcrumb] = useState<Array<{ id: string; username: string; levelIndex: number | null }>>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  // A CREDIT agent's Deposit / Withdraw / Credit reference opened from its row menu (the row's D / W / CR
  // buttons open their own dialogs). chipsVersion tells the stats cards that chips moved.
  const [chipDialog, setChipDialog] = useState<ChipDialog | null>(null);
  const [chipsVersion, setChipsVersion] = useState(0);
  const chipActor = useChipActor();
  const [settlementModalVisible, setSettlementModalVisible] = useState(false);
  const [selectedAgentForSettlement, setSelectedAgentForSettlement] = useState<AgentSettlementSelection | null>(null);
  const [settleLoadingId, setSettleLoadingId] = useState<string | null>(null);
  // Pay opens a picker of the agent's closed, unpaid IST weeks (CommissionCyclePayDialog), never a free-form amount.
  const [payTarget, setPayTarget] = useState<{ agentId: string; username: string | null } | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'tree'>('table');
  const [exportingAgents, setExportingAgents] = useState(false);
  const apolloClient = useApolloClient();


  const searchTerm = debouncedQuery && debouncedQuery.trim().length >= 2 ? debouncedQuery.trim() : undefined;
  const queryVariables = useMemo(
    () => ({
      query: searchTerm,
      schemeType: schemeType || undefined,
      status: status || undefined,
      // For agents: use logged-in agent's ID to fetch sub-agents (even if filter is not selected)
      // For admins: when no parent selected, show only direct (root) agents; when parent selected, show its children
      parentAgentId: isAgentLoggedIn && agent?.id
        ? (selectedParentAgentId || agent.id) // Use filter selection or logged-in agent's ID
        : selectedParentAgentId || undefined, // For admins, use filter selection
      // Admin only: when no parent is selected and nothing is searched, list the root agents. A search
      // looks through every level, so a sub-agent can be found by name.
      directOnly: !isAgentLoggedIn && !selectedParentAgentId && !searchTerm ? true : undefined,
    }),
    [searchTerm, schemeType, status, selectedParentAgentId, isAgentLoggedIn, agent?.id]
  );

  const {
    data,
    loading: fetching,
    refetch,
    error: agentsError,
  } = useQuery<AgentsPageData>(AGENTS_PAGE_QUERY, {
    variables: {
      ...queryVariables,
      offset: (currentPage - 1) * pageSize,
      limit: pageSize,
    },
    errorPolicy: "all",
    fetchPolicy: "network-only",
    onCompleted: () => setMainLoaded(true),
    onError: () => setMainLoaded(true),
  });

  // Reset to first page when filters change (useQuery refetches automatically when variables change)
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedQuery, schemeType, status, selectedParentAgentId]);

  // Reset parent agent selection and breadcrumb when scheme type changes (only for admins)
  // For agents, keep filter empty but query will still use their ID
  useEffect(() => {
    if (!isAgentLoggedIn) {
      setSelectedParentAgentId(undefined);
      setBreadcrumb([]);
    } else {
      setBreadcrumb([]);
    }
  }, [schemeType, isAgentLoggedIn]);

  // Handle breadcrumb segment click - navigate back
  const handleBreadcrumbClick = (index: number) => {
    const newBreadcrumb = breadcrumb.slice(0, index + 1);
    setBreadcrumb(newBreadcrumb);
    if (newBreadcrumb.length === 0) {
      setSelectedParentAgentId(undefined);
    } else {
      setSelectedParentAgentId(newBreadcrumb[newBreadcrumb.length - 1].id);
    }
    setCurrentPage(1);
  };

  const agentItems = useMemo(() => data?.agents?.agentsPage?.items ?? [], [data]);
  const totalAgents = data?.agents?.agentsPage?.total ?? 0;

  const { data: statsData } = useQuery<AgentsPageData>(AGENTS_STATS_QUERY, {
    variables: {
      ...queryVariables,
      offset: (currentPage - 1) * pageSize,
      limit: pageSize,
    },
    skip: !mainLoaded || agentItems.length === 0,
    fetchPolicy: "network-only",
  });

  const statsMap = useMemo(() => {
    const map = new Map<string, AgentListStats>();
    const withStats = statsData?.agents?.agentsPage?.itemsWithStats ?? [];
    for (const s of withStats) {
      if (s?.agent?.id && s?.stats) map.set(s.agent.id, s.stats);
    }
    return map;
  }, [statsData]);

  // CREDIT agents' chips for the same page, read beside the list (not after it): they are the scheme's main figures.
  const creditList = schemeType === 'CREDIT';
  const {
    data: chipsData,
    loading: chipsLoading,
    error: chipsError,
    refetch: refetchChips,
  } = useQuery<AgentsChipsData>(AGENTS_CHIPS_QUERY, {
    ...CHIP_READ_OPTIONS,
    variables: {
      ...queryVariables,
      offset: (currentPage - 1) * pageSize,
      limit: pageSize,
    },
    skip: !creditList,
  });
  const chipsMap = useMemo(() => chipsById(chipsData?.agents?.agentsPage?.items), [chipsData]);
  const chipsFailed = creditList && !chipsLoading && !chipsData && !!chipsError;

  const agents = useMemo(
    () => agentItems.map((item: AgentListRow) => ({ ...item, stats: statsMap.get(item.id) || null, chips: chipsMap.get(item.id) ?? null })),
    [agentItems, statsMap, chipsMap]
  );

  // After a deposit, withdrawal or credit reference change: this page's chips, and the stats cards' totals.
  const chipsChanged = () => {
    setChipsVersion(version => version + 1);
    void refetchChips().catch(() => { /* the chips cells show the read's own failure */ });
  };
  // D / W / CR on a row belong to its direct parent only (spec decision 3): an agent's own sub-agents, an
  // admin's root agents. The server checks it again.
  const chipsOwnedBy = (row: AgentListRow): ChipAccount | null =>
    row.chips && chipActor.canManage && isDirectParent(row.chips, chipActor.agentId) ? row.chips : null;

  // Fetch agents for selector dropdown (filtered by current scheme type)
  // For agents: fetch their own profile and sub-agents
  // For admins: fetch all agents
  const { data: agentsForSelectorData } = useQuery<AgentsPageData>(AGENTS_FOR_SELECTOR_QUERY, {
    variables: {
      schemeType: schemeType || undefined,
      parentAgentId: isAgentLoggedIn && agent?.id ? agent.id : undefined,
    },
    errorPolicy: 'all',
    skip: !secondaryReady,
  });

  let agentsForSelector = agentsForSelectorData?.agents?.agentsPage?.items ?? [];

  // For agents: remove logged-in agent from selector list (they shouldn't filter by themselves)
  // Only show their sub-agents in the filter
  if (isAgentLoggedIn && agent?.id) {
    agentsForSelector = agentsForSelector.filter((a: AgentListRow) => a.id !== agent.id);
  }

  // Ensure all agents have username (fallback to id if missing)
  agentsForSelector = agentsForSelector.map((a: AgentListRow) => ({
    ...a,
    username: a.username || a.id,
  }));

  const [updateAgentStatus, { loading: updatingStatus }] = useMutation(UPDATE_AGENT_STATUS_MUTATION);
  const [settleAgent] = useMutation(SETTLE_AGENT_MUTATION, {
    onCompleted: (data) => {
      if (data.settleAgent.success) {
        notify.success(data.settleAgent.message, 'Settlement Successful');
        setSettlementModalVisible(false);
        setSelectedAgentForSettlement(null);
        refetch();
      } else {
        notify.error(data.settleAgent.message, 'Settlement Failed');
      }
    },
    onError: (error) => {
      notify.error(error.message, 'Settlement Error');
    },
  });
  // The pending row of the agent being settled: its exact window (periodTo), direction and breakdown.
  const [fetchPendingSettlements] = useLazyQuery<{ pendingSettlements?: PendingSettlement[] }>(PENDING_SETTLEMENTS_QUERY, { fetchPolicy: 'network-only' });

  // Handle status change
  const handleStatusChange = async (agentId: string, newStatus: string, currentStatus: string) => {
    if (newStatus === currentStatus) return;

    try {
      const result = await updateAgentStatus({
        variables: {
          agentId,
          status: newStatus,
        },
        refetchQueries: [
          {
            query: AGENTS_PAGE_QUERY,
            variables: {
              ...queryVariables,
              offset: (currentPage - 1) * pageSize,
              limit: pageSize,
            },
          },
        ],
      });

      if (result.data?.agents?.updateAgentStatus) {
        notify.success(
          `Agent status updated to ${newStatus}`,
          'Status Updated'
        );
        // A CREDIT agent's chips carry its status: D is paused while it is not ACTIVE.
        if (schemeType === 'CREDIT') void refetchChips().catch(() => { /* the chips cells show the read's own failure */ });
      }
    } catch (error: unknown) {
      notify.error(
        (error instanceof Error ? error.message : '') || 'Failed to update agent status',
        'Update Failed'
      );
    }
  };

  const cells = agentRowCells({ formatAmount, chipsFailed })
  const { formatCurrency } = cells
  // Settle from the agent's pending row (fetched on open): the amount, direction and breakdown the modal shows and
  // the window (periodTo) the settle posts are the same. The list figure is the fallback when the row is missing.
  const openSettlement = async (row: AgentListRow) => {
    // Only SHARING agents settle from the list (agentRowMoneyActions); a CREDIT agent's settle is a chip D/W.
    const base: AgentSettlementSelection = { agentId: row.id, agent: { id: row.id, username: row.username, schemeType: row.schemeType }, schemeType: row.schemeType, pendingAmount: row.stats?.pendingSettlement || 0, settlementType: 'P_L' }
    setSettleLoadingId(row.id)
    let selection = base
    try {
      const { data } = await fetchPendingSettlements({ variables: { schemeType: row.schemeType } })
      const fresh = data?.pendingSettlements?.find(item => item.agentId === row.id)
      if (fresh) selection = { ...base, pendingAmount: Number(fresh.pendingAmount) || 0, settlementDirection: fresh.settlementDirection ?? null, periodTo: fresh.periodTo ?? null, settlementBreakdownByDomain: fresh.settlementBreakdownByDomain }
    } catch { /* keep the list figure */ }
    finally { setSettleLoadingId(null) }
    setSelectedAgentForSettlement(selection); setSettlementModalVisible(true)
  }
  const openCommission = (row: AgentListRow) => { setPayTarget({ agentId: row.id, username: row.username ?? null }) }
  const handleExportAgents = async () => {
    if (!agents.length) { toast({ tone: 'warn', title: 'No Data', message: 'There are no agents to export.' }); return }
    setExportingAgents(true)
    // Every agent the filters match, not only the page on screen: the sheet's title states the filter's total.
    try { const all = await loadAgentsForExport(apolloClient, queryVariables, { total: totalAgents, withChips: creditList }); await exportAgentsToExcel(all, totalAgents); toast({ tone: 'ok', title: 'Export Complete', message: `${all.length.toLocaleString()} ${all.length === 1 ? 'agent' : 'agents'} exported to Excel.` }) }
    catch (error) { toast({ tone: 'error', title: 'Export Failed', message: error instanceof Error ? error.message : 'Something went wrong during export.' }) }
    finally { setExportingAgents(false) }
  }
  // Settle / Pay follow the hierarchy rules in agentRowMoneyActions (agents: direct children only).
  const moneyActions = (row: AgentListRow) => agentRowMoneyActions(row, { agentId: agent?.id, isWhitelabelAdmin })
  // One action in front (what the row needs now), the rest in its ⋯ menu.
  const rowActions = (row: AgentListRow) => {
    const money = moneyActions(row)
    const due = hasPendingAmount(row.stats?.pendingSettlement)
    const earned = (row.stats?.commissionEarned ?? 0) > 0
    const name = row.username || row.id
    const chips = chipsOwnedBy(row)
    const primary = agentPrimaryAction(row, { ...money, hasPending: due, chips: !!chips })
    return <div className={styles.rowActions}>
      {primary === 'settle' ? <Button size="sm" loading={settleLoadingId === row.id} onClick={() => void openSettlement(row)}>Settle now</Button>
        : primary === 'pay' ? <Button size="sm" onClick={() => openCommission(row)}>Pay commission</Button>
        : primary === 'reactivate' ? <Button size="sm" loading={updatingStatus} onClick={() => void handleStatusChange(row.id, 'ACTIVE', row.status)}>Reactivate</Button>
        : primary === 'chips' && chips ? <ChipActions account={chips} onDone={chipsChanged} />
        : <Link to={`/agents/${row.id}`} className={buttonClassName({ size: 'sm' })} aria-label={`View profile ${name}`}>View</Link>}
      <Menu trigger={<IconButton size="sm" label={`More actions for ${name}`} icon={<IconDots size={16} />} />}>
        <MenuItem onSelect={() => navigate(`/agents/${row.id}`)}>View profile</MenuItem>
        {/* Admins edit any agent; an agent edits its sub-agents (the rows here), never itself. */}
        {row.id !== agent?.id && <RBACGuard required={[{ domain: 'agents.profile', actions: ['update'] }]} bypassForAgents fallback={null}>
          <MenuItem onSelect={() => navigate(`/agents/${row.id}/edit`)}>Edit agent</MenuItem>
        </RBACGuard>}
        {chips && <>
          <MenuItem onSelect={() => setChipDialog({ kind: 'deposit', account: chips })}>Deposit chips</MenuItem>
          <MenuItem onSelect={() => setChipDialog({ kind: 'withdraw', account: chips })}>Withdraw chips</MenuItem>
          <MenuItem onSelect={() => setChipDialog({ kind: 'creditReference', account: chips })}>Set credit reference</MenuItem>
        </>}
        {money.settle && <MenuItem disabled={!due} onSelect={() => void openSettlement(row)}>{due ? 'Settle Now' : 'Settle Now (nothing pending)'}</MenuItem>}
        {money.pay && <MenuItem disabled={!earned} onSelect={() => openCommission(row)}>{earned ? 'Pay Commission' : 'Pay Commission (nothing earned)'}</MenuItem>}
        <MenuSeparator />
        <MenuLabel>Status</MenuLabel>
        {AGENT_STATUSES.map(value => <MenuItem key={value} type="radio" checked={row.status === value} tone={value === 'SUSPENDED' ? 'danger' : 'default'}
          onSelect={() => void handleStatusChange(row.id, value, row.status)}>{agentStatusLabel(value)}</MenuItem>)}
      </Menu>
    </div>
  }
  const columns: DataTableColumn<AgentListRow>[] = [
    { key: 'details', header: 'Agent', cell: cells.identity, minWidth: 240 },
    { key: 'players', header: 'Players', cell: cells.playersCell, minWidth: 150 },
    ...(schemeType === 'SHARING' ? [{ key: 'sharing', header: 'Sharing', cell: cells.sharing, minWidth: 130 }, { key: 'dw', header: 'Deposits / Withdrawals', cell: cells.flows, minWidth: 180 }] : []),
    ...(schemeType === 'CREDIT' ? [{ key: 'chips', header: 'Chips', cell: cells.chipsCell, minWidth: 160 }, { key: 'refPnl', header: 'Ref P/L', cell: cells.refPnlCell, minWidth: 170 }] : []),
    ...(['SHARING', 'CREDIT'].includes(schemeType) ? [{ key: 'performance', header: 'Performance', cell: cells.performance, minWidth: 200 }] : []),
    ...(schemeType === 'SHARING' ? [{ key: 'settlement', header: 'Pending settlement', cell: cells.pendingCell, minWidth: 170 }] : []),
    ...(schemeType === 'COMMISSION' ? [{ key: 'commission', header: 'Commission', cell: cells.commission, minWidth: 220 }, { key: 'turnover', header: 'Turnover', cell: cells.turnoverCell, minWidth: 140, align: 'right' as const }] : []),
    { key: 'status', header: 'Status', cell: cells.statusCell, minWidth: 140 },
    { key: 'actions', header: 'Actions', cell: row => rowActions(row), minWidth: 170, sticky: 'end' },
  ]
  const schemeTabs = [{ label: 'Commission', value: 'COMMISSION' }, { label: 'Sharing', value: 'SHARING' }, { label: 'Credit', value: 'CREDIT' }]
    .map(item => ({ ...item, count: schemeCounts ? schemeCounts[item.value] ?? 0 : undefined }))
  const agentCount = `${totalAgents} ${queryVariables.directOnly ? 'top-level ' : ''}${totalAgents === 1 ? 'agent' : 'agents'}`
  const pagination = <Pagination loading={fetching} current={currentPage} pageSize={pageSize} total={totalAgents} onChange={setCurrentPage} onPageSizeChange={size => { setPageSize(size); setCurrentPage(1) }} itemName="agents" pageSizeOptions={[10, 20, 50, 100]} />
  return <Page maxWidth="none" className={styles.page}>
    {/* One ink button (Add Agent); Export goes to the toolbar's "…" menu. The count is the toolbar's second line. */}
    <PageHeader title={isAgentLoggedIn ? 'Sub Agents' : 'Agents'} sub={eyebrow ? `${eyebrow} · ${agentCount}` : agentCount}
      actions={canCreateSubAgent ? <Link to={isAgentLoggedIn ? '/agent/create' : '/agents/create'} className={buttonClassName({ variant: 'primary' })}><IconPlus size={16} aria-hidden />Add agent</Link> : null}
      menu={<MenuItem icon={<IconDownload size={16} />} disabled={!agents.length || fetching || exportingAgents} onSelect={() => void handleExportAgents()}>Export Excel</MenuItem>} />
    <StatsCards schemeType={schemeType} defer={!mainLoaded} ownNetwork={isAgentLoggedIn} chipsVersion={chipsVersion} />
    <Card body="table" aria-label={isAgentLoggedIn ? 'Sub agents' : 'Agents'}>
      <div className={styles.cardHead}>
        <div className={styles.headRow}>
          {showSchemeSelector ? <Tabs variant="segmented" label="Agent scheme" idPrefix="agents-scheme" items={schemeTabs} value={schemeType} onChange={handleSchemeTypeChange} /> : <span />}
          <Tabs variant="segmented" size="sm" value={viewMode} items={[{ label: 'Table', value: 'table' }, { label: 'Tree', value: 'tree' }]} onChange={setViewMode} label="Agent view" idPrefix="agents-view" />
        </div>
        <FiltersBar query={query} status={status} onChangeQuery={setQuery} onChangeStatus={setStatus} onClearAll={() => { setQuery(''); setStatus(''); setSelectedParentAgentId(undefined); setBreadcrumb([]); setCurrentPage(1); void refetch() }} schemeType={schemeType} selectedParentAgentId={selectedParentAgentId} onChangeParentAgent={setSelectedParentAgentId} agentsForSelector={agentsForSelector} loggedInAgentId={isAgentLoggedIn ? agent?.id : undefined} />
      </div>
      {breadcrumb.length > 0 && <nav className={styles.breadcrumb} aria-label="Agent hierarchy"><Button variant="link" onClick={() => { setBreadcrumb([]); setSelectedParentAgentId(undefined); setCurrentPage(1) }}>All agents</Button>{breadcrumb.map((item, index) => <Button key={item.id} variant="link" onClick={() => handleBreadcrumbClick(index)}>{item.username} {item.levelIndex ? agentLevelNames[item.levelIndex] || `Level ${item.levelIndex}` : ''}</Button>)}</nav>}
      {agentsError && <Notice tone="error" title="Unable to load agents">{agentsError.message}<Button onClick={() => void refetch()}>Retry</Button></Notice>}
      <div role="tabpanel" id={tabPanelId('agents-view', viewMode)} aria-labelledby={tabId('agents-view', viewMode)}>{viewMode === 'table' ? <><DataTable label="Agents list" columns={columns} rows={agents} rowKey={row => row.id} state={fetching ? 'loading' : 'ready'} pagination={false} empty="No agents found" width="wide" />{pagination}</> : <>
        {fetching ? <LoadingState label="Loading agent tree" /> : agents.length ? <AgentTreeView
          key={JSON.stringify([queryVariables, currentPage, pageSize])}
          roots={agents} schemeType={schemeType} status={status}
          formatAmount={formatCurrency} pending={cells.pendingFact} lastLogin={cells.getTimeAgo}
          onChipsChanged={chipsChanged}
        /> : <EmptyState title="No agents found" />}
        {pagination}
      </>}</div>
    </Card>
    {chipDialog && <ChipTransferModal open={chipDialog.kind !== 'creditReference'} onOpenChange={open => { if (!open) setChipDialog(null) }} account={chipDialog.account} direction={chipDialog.kind === 'withdraw' ? 'withdraw' : 'deposit'} onDone={chipsChanged} />}
    {chipDialog && <CreditReferenceModal open={chipDialog.kind === 'creditReference'} onOpenChange={open => { if (!open) setChipDialog(null) }} account={chipDialog.account} onDone={chipsChanged} />}
    {selectedAgentForSettlement && <SettlementModal visible={settlementModalVisible} agent={selectedAgentForSettlement} onCancel={() => { setSettlementModalVisible(false); setSelectedAgentForSettlement(null) }} onSubmit={async (values: { amount?: number; direction?: string; notes?: string }) => {
      const notes = String(values.notes ?? '').trim()
      if (notes.length < 3) { notify.error('Notes must be at least 3 characters', 'Validation'); return }
      // SHARING settles exactly the window the pending row covers (its periodTo), so the posted amount is the shown one.
      await settleAgent({ variables: { input: { agentId: selectedAgentForSettlement.agentId, settlementType: selectedAgentForSettlement.settlementType, amount: values.amount, direction: values.direction, notes, ...sharingSettlePeriod(selectedAgentForSettlement) } } })
    }} formatCurrency={formatCurrency} />}
    <CommissionCyclePayDialog open={payTarget != null} agentId={payTarget?.agentId} username={payTarget?.username ?? null} onClose={() => setPayTarget(null)} onPaid={() => { void refetch() }} />
  </Page>
}
