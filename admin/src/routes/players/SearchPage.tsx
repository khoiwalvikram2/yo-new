import { useMemo, useState, useEffect, useRef } from "react";
import { useQuery, useLazyQuery } from "@apollo/client";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { IconDownload, IconMaximize, IconMinimize, IconPlus } from "@tabler/icons-react";
import { Button } from "@/ui/components/Button";
import { buttonClassName } from "@/ui/components/buttonClassName";
import { Card } from "@/ui/components/Card";
import { Disclosure } from "@/ui/components/Disclosure";
import { MenuItem } from "@/ui/components/Menu";
import { Notice } from "@/ui/components/Notice";
import { Page } from "@/ui/components/Page";
import { PageHeader } from "@/ui/components/PageHeader";
import { Tabs } from "@/ui/components/Tabs";
import { strokeFor } from "@/ui/components/icons";
import { tabId, tabPanelId } from "@/ui/components/tabIds";
import { useCurrency } from "@/shared/core/CurrencyContext";
import { usePlayersUiStore } from "@/state/playersUiStore";
import { useAuthStore } from "@/shared/core/authStore";
import { useSearch } from "@/shared/hooks/useSearch";
import { useSearchParamUpdates } from "@/shared/hooks/useSearchParamUpdates";
import { useAgentSubtree } from "@/shared/hooks/useAgentSubtree";
import dayjs from "dayjs";
import { nowIST } from "@/shared/utils/date";
import { RBACGuard } from "@/shared/core/RBACGuard";
import type { Player } from "@/shared/types/player";
import { EMPTY_PLAYERS, playerParentTypeFor, playerQueryScope, playerTabOptions, type SearchPlayer, type SearchPlayerStats, type StatsRow } from "./playersSearchModel";
import { useModulesOff } from "@/shared/core/moduleAccessStore";
import { AGENTS_FOR_SELECTOR_QUERY, PlayerStatsByIdsQuery, UsersPageQuery } from "./playersSearchQueries";
import { useElementFullscreen } from "./useElementFullscreen";
import { usePlayerListExport } from "./usePlayerListExport";
import { FiltersBar } from "./components/FiltersBar";
import { StatsCards } from "./components/StatsCards";
import { PlayersTable } from "./components/PlayersTable";
import { RecentActivity } from "./components/RecentActivity";
import { ActionsDrawer } from "./components/ActionsDrawer";
import { PlayerQuickActions } from "./components/PlayerQuickActions";
import { usePlayerDialogs } from "./components/usePlayerDialogs";
import type { PlayerActionHandlers } from "./components/usePlayerActions";
import styles from "./PlayersSearch.module.css";

const VIEW_TABS = "players-view";

export default function PlayersListPage() {
  return (
    <RBACGuard required={[{ domain: 'players.list', actions: ['view'] }]} bypassForAgents>
      <PlayersListPageContent />
    </RBACGuard>
  );
}

/** The players list on the list pattern (spec 5.8): the toolbar (Add Player its one main button, Fullscreen and
 *  Export in its "…"), one stat strip, Insights behind a disclosure, and the table card, whose head holds the
 *  player-type views and the one search; the other filters sit behind Filters. */
function PlayersListPageContent() {
  const { convertFromWhitelabelCurrency } = useCurrency();
  const { open: drawerOpen, activeUserId } = usePlayersUiStore((s) => s.drawer);
  const openDrawer = usePlayersUiStore((s) => s.openDrawer);
  const closeDrawer = usePlayersUiStore((s) => s.closeDrawer);
  const selectedUser = usePlayersUiStore((s) => s.selectedUser);
  const setSelectedUser = usePlayersUiStore((s) => s.setSelectedUser);
  
  // Auth state for role-based tabs
  const agent = useAuthStore((s) => s.agent);
  const isAgentLoggedIn = !!agent;
  const agentSchemeType = agent?.schemeType;

  // URL params for tab persistence
  const [searchParams, setSearchParams] = useSearchParams();
  
  // Agents switched off for the whitelabel take the agent-parent groups and the agent filter (owner 2026-12-10).
  const modulesOff = useModulesOff();
  const agentsOff = modulesOff.includes('agents');
  const tabOptions = playerTabOptions(isAgentLoggedIn ? agentSchemeType : undefined, modulesOff);
  const defaultTab = isAgentLoggedIn && agentSchemeType === 'COMMISSION' ? null : 'ALL';
  
  // Initialize parentType from URL or default
  const initialParentType = playerParentTypeFor(searchParams.get('playerType') || defaultTab || 'ALL', modulesOff);
  const [parentType, setParentType] = useState(initialParentType);
  const [agentId, setAgentId] = useState<string | undefined>(undefined);

  // A link may carry the search (?search=, the global search's "See all Players").
  const { query, setQuery, debouncedQuery } = useSearch({ minLength: 2, initialQuery: searchParams.get('search') ?? '' });
  useSearchParamUpdates(setQuery);
  const [mainLoaded, setMainLoaded] = useState(false);
  const [secondaryReady, setSecondaryReady] = useState(false);

  useEffect(() => {
    if (!mainLoaded) return;
    const t = setTimeout(() => setSecondaryReady(true), 300);
    return () => clearTimeout(t);
  }, [mainLoaded]);
  const [status, setStatus] = useState("");
  const [balanceRange, setBalanceRange] = useState("");
  const [registered, setRegistered] = useState("");
  const [playerTypeFilter, setPlayerTypeFilter] = useState<'' | 'REGULAR' | 'WHITELABEL_CREDIT'>("");
  const [registeredRange, setRegisteredRange] = useState<{
    from?: string;
    to?: string;
  }>({});
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const pageContainerRef = useRef<HTMLDivElement>(null);
  
  // Handle tab change with URL persistence
  const handleTabChange = (value: string | number) => {
    const newValue = String(value);
    setParentType(newValue);
    setAgentId(undefined); // Reset agent filter when tab changes
    if (newValue !== 'ALL' && newValue !== 'DIRECT') setPlayerTypeFilter(''); // Hide filter on other tabs
    setCurrentPage(1);
    setSearchParams({ playerType: newValue });
  };
  
  // Fetch agents for dropdown based on current parentType
  const getAgentSchemeTypeForSelector = () => {
    if (isAgentLoggedIn) {
      return agentSchemeType; // For agents, fetch their own sub-agents
    }
    // For admin, fetch agents matching the selected tab
    if (parentType === 'SHARING') return 'SHARING';
    if (parentType === 'CREDIT') return 'CREDIT';
    if (parentType === 'COMMISSION') return 'COMMISSION';
    return undefined; // For ALL/DIRECT, fetch all agents
  };
  
  // Admins list the tenant's agents. agentsPage answers an agent with only itself, so an agent's
  // filter lists its sub-agents at every level instead (read through the hierarchy).
  const { data: agentsForSelectorData } = useQuery(AGENTS_FOR_SELECTOR_QUERY, {
    variables: {
      schemeType: getAgentSchemeTypeForSelector(),
    },
    errorPolicy: 'all',
    skip: agentsOff || isAgentLoggedIn || parentType === 'DIRECT' || !secondaryReady,
  });
  const agentSubtree = useAgentSubtree(agent?.id, { skip: !isAgentLoggedIn || parentType === 'DIRECT' || !secondaryReady });
  const agentsForSelector = useMemo(() => isAgentLoggedIn
    ? agentSubtree.agents.map((subAgent) => ({ id: subAgent.id, username: subAgent.username, description: `L${subAgent.levelIndex ?? subAgent.depth + 1}${subAgent.status.toUpperCase() === 'ACTIVE' ? '' : ` · ${subAgent.status.toLowerCase()}`}` }))
    : (agentsForSelectorData?.agents?.agentsPage?.items ?? []), [isAgentLoggedIn, agentSubtree.agents, agentsForSelectorData]);

  // Compute registered date range once when filter changes to avoid refetch loops
  useEffect(() => {
    if (!registered) {
      setRegisteredRange({});
      return;
    }
    // Don't override custom range - it's managed by the date picker
    if (registered === "custom") {
      // Keep existing registeredRange if already set, otherwise do nothing
      return;
    }
    const now = nowIST();
    let from: dayjs.Dayjs | undefined;
    if (registered === "7days")
      from = now.subtract(7, 'day');
    else if (registered === "30days")
      from = now.subtract(30, 'day');
    else if (registered === "90days")
      from = now.subtract(90, 'day');
    else from = undefined;
    setRegisteredRange({
      from: from ? from.startOf('day').toISOString() : undefined,
      to: now.endOf('day').toISOString(),
    });
  }, [registered]);

  // Parse balance range once; memoize
  const { balanceMin, balanceMax } = useMemo(() => {
    if (!balanceRange)
      return {
        balanceMin: undefined as number | undefined,
        balanceMax: undefined as number | undefined,
      };
    if (balanceRange.includes("-")) {
      const [minStr, maxStr] = balanceRange.split("-");
      return { balanceMin: Number(minStr), balanceMax: Number(maxStr) };
    }
    if (balanceRange.endsWith("+")) {
      return {
        balanceMin: Number(balanceRange.replace("+", "")),
        balanceMax: undefined,
      };
    }
    return { balanceMin: undefined, balanceMax: undefined };
  }, [balanceRange]);

  // Agents use the backend's existing onlyDirect scope; admin uses parentType.
  // Only pass playerType filter when tab is ALL or DIRECT (where both types appear)
  // The player type names credit players, which go with agents: no type filter while agents are off.
  const effectivePlayerTypeFilter = (parentType === 'ALL' || parentType === 'DIRECT') && !agentsOff && playerTypeFilter
    ? playerTypeFilter
    : undefined;

  // Memoize variables to prevent identity change on every render
  const queryVariables = useMemo(
    () => ({
      query: debouncedQuery && debouncedQuery.trim().length >= 2 ? debouncedQuery : undefined,
      status: status
        ? status === "active"
          ? "ACTIVE"
          : status === "inactive"
          ? "INACTIVE"
          : status === "suspended"
          ? "SUSPENDED"
          : undefined
        : undefined,
      balanceMin,
      balanceMax,
      registeredFrom: registeredRange.from,
      registeredTo: registeredRange.to,
      ...playerQueryScope(parentType, isAgentLoggedIn),
      agentId: agentId || undefined,
      playerType: effectivePlayerTypeFilter || undefined,
    }),
    [
      debouncedQuery,
      status,
      balanceMin,
      balanceMax,
      registeredRange.from,
      registeredRange.to,
      parentType,
      agentId,
      isAgentLoggedIn,
      effectivePlayerTypeFilter,
    ]
  );

  const {
    data,
    loading: fetching,
    error: queryError,
    refetch,
  } = useQuery(UsersPageQuery, {
    variables: {
      ...queryVariables,
      offset: (currentPage - 1) * pageSize,
      limit: pageSize,
    },
    errorPolicy: "all",
    fetchPolicy: "network-only",
    nextFetchPolicy: "network-only",
    onCompleted: () => setMainLoaded(true),
    onError: () => setMainLoaded(true),
  });

  const items: SearchPlayer[] = data?.usersPage?.items ?? EMPTY_PLAYERS;
  const pagePlayerIds: string[] = useMemo(
    () => items.map((item: { id: string }) => item.id).filter(Boolean),
    [items]
  );

  const STATS_BATCH = 25;
  const firstBatchIds = useMemo(() => pagePlayerIds.slice(0, STATS_BATCH), [pagePlayerIds]);
  const remainingBatchIds = useMemo(() => {
    if (pagePlayerIds.length <= STATS_BATCH) return [] as string[][];
    const rest: string[][] = [];
    for (let i = STATS_BATCH; i < pagePlayerIds.length; i += STATS_BATCH) {
      rest.push(pagePlayerIds.slice(i, i + STATS_BATCH));
    }
    return rest;
  }, [pagePlayerIds]);

  const { data: statsData } = useQuery(PlayerStatsByIdsQuery, {
    variables: { ids: firstBatchIds },
    skip: firstBatchIds.length === 0,
    errorPolicy: "all",
    fetchPolicy: "cache-first",
    nextFetchPolicy: "cache-first",
  });

  const [fetchMoreStats] = useLazyQuery(PlayerStatsByIdsQuery, {
    errorPolicy: "all",
    fetchPolicy: "cache-first",
  });

  const [extraStats, setExtraStats] = useState<StatsRow[]>([]);
  const prevIdsRef = useRef<string>("");
  useEffect(() => {
    const key = pagePlayerIds.join(",");
    if (key === prevIdsRef.current) return;
    prevIdsRef.current = key;
    setExtraStats([]);
    if (remainingBatchIds.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const batch of remainingBatchIds) {
        if (cancelled) break;
        try {
          const { data: d } = await fetchMoreStats({ variables: { ids: batch } });
          if (!cancelled && d?.playersStatsByIds) {
            setExtraStats((prev) => [...prev, ...d.playersStatsByIds]);
          }
        } catch { /* Later stats batches are best-effort, as before. */ }
      }
    })();
    return () => { cancelled = true; };
  }, [pagePlayerIds, remainingBatchIds, fetchMoreStats]);

  // Reset to first page when filters change (useQuery refetches automatically when variables change)
  useEffect(() => {
    setCurrentPage(1);
  }, [
    debouncedQuery,
    status,
    balanceMin,
    balanceMax,
    registered,
    registeredRange.from,
    registeredRange.to,
    parentType,
    agentId,
    playerTypeFilter,
  ]);

  const statsByPlayerId = useMemo(() => {
    const rows = [...(statsData?.playersStatsByIds ?? []), ...extraStats];
    const map = new Map<string, SearchPlayerStats | undefined>();
    for (const row of rows) {
      if (row?.playerId) map.set(String(row.playerId), row.stats ?? undefined);
    }
    return map;
  }, [statsData, extraStats]);

  // Merge async stats into already-loaded page players
  const players: SearchPlayer[] = useMemo(() => {
    return items.map((item: Player) => ({
      ...item,
      stats: statsByPlayerId.get(String(item.id)),
    }));
  }, [items, statsByPlayerId]);

  const totalPlayers = data?.usersPage?.total ?? 0;

  // Export Excel writes the whole list under the current filters; Fullscreen shows the page alone.
  const exporter = usePlayerListExport(queryVariables, players.length);
  const { fullscreen, toggle: toggleFullscreen } = useElementFullscreen(pageContainerRef);
  const [insightsSeen, setInsightsSeen] = useState(false);

  const navigate = useNavigate();
  const { open: openDialog, dialogs } = usePlayerDialogs(() => void refetch());
  const handlers: PlayerActionHandlers = {
    view: (p) => navigate(`/players/profile/${p.id}`),
    ...openDialog,
  };
  const closeDetails = () => { closeDrawer(); setSelectedUser(null); };
  // From the drawer, an action closes it first: one layer at a time.
  const fromDrawer: PlayerActionHandlers = {
    view: (p) => { closeDetails(); handlers.view(p); },
    adjustBalance: (p) => { closeDetails(); handlers.adjustBalance(p); },
    specialBonus: (p) => { closeDetails(); handlers.specialBonus(p); },
    remark: (p) => { closeDetails(); handlers.remark(p); },
    chips: (account, dialog) => { closeDetails(); handlers.chips(account, dialog); },
  };

  const sub = data?.usersPage ? `People · ${totalPlayers.toLocaleString()} ${totalPlayers === 1 ? "player" : "players"}` : "People";
  const menu = <>
    <MenuItem icon={fullscreen ? <IconMinimize size={16} stroke={strokeFor(16)} /> : <IconMaximize size={16} stroke={strokeFor(16)} />} onSelect={toggleFullscreen}>{fullscreen ? "Exit fullscreen" : "Fullscreen"}</MenuItem>
    <MenuItem icon={<IconDownload size={16} stroke={strokeFor(16)} />} disabled={!players.length || fetching || exporter.exporting} onSelect={() => void exporter.run()}>{exporter.exporting ? "Exporting…" : "Export Excel"}</MenuItem>
  </>;

  const table = (
    <PlayersTable
      players={players}
      fetching={fetching}
      parentType={parentType}
      loggedInAgentSchemeType={isAgentLoggedIn ? agentSchemeType : undefined}
      convertFromWhitelabelCurrency={(n: number) => Number(convertFromWhitelabelCurrency(Number(n)))}
      onOpen={(u) => openDrawer(u as Player)}
      openId={drawerOpen ? activeUserId : null}
      actions={handlers}
      pagination={{ current: currentPage, pageSize, total: totalPlayers, onChange: setCurrentPage, onPageSizeChange: setPageSize, loading: fetching, pageSizeOptions: [10, 20, 50, 100] }}
    />
  );

  return (
    <div ref={pageContainerRef} className={styles.fullscreen}>
      <Page maxWidth="none" className={styles.page}>
        <PageHeader title="Players" sub={sub} menu={menu}
          actions={<Link to="/players/create" className={buttonClassName({ variant: "primary" })}><IconPlus size={16} stroke={strokeFor(16)} aria-hidden="true" />Add player</Link>} />
        {queryError && <Notice tone="error" action={<Button size="sm" onClick={() => void refetch()}>Retry</Button>}>{queryError.message}</Notice>}
        <StatsCards parentType={parentType} defer={!mainLoaded} />
        <div className={styles.insights}>
          <Disclosure title="Insights" summary="Recent registrations and high-value players" onToggle={(open) => { if (open) setInsightsSeen(true); }}>
            <RecentActivity defer={!secondaryReady || !insightsSeen} />
          </Disclosure>
        </div>
        <Card body="table" className={styles.listCard} aria-label="Players list">
          <div className={styles.head}>
            {tabOptions.length > 0 && <Tabs variant="segmented" size="sm" label="Player group" idPrefix={VIEW_TABS} value={parentType} items={tabOptions} onChange={handleTabChange} className={styles.views} />}
            <div className={styles.find}>
              <FiltersBar
                className={styles.filterBar}
                query={query}
                status={status}
                balanceRange={balanceRange}
                registered={registered}
                registeredRange={registeredRange}
                onChangeQuery={setQuery}
                onChangeStatus={setStatus}
                onChangeBalanceRange={setBalanceRange}
                onChangeRegistered={setRegistered}
                onChangeRegisteredRange={setRegisteredRange}
                onClearAll={() => {
                  setQuery('');
                  setStatus("");
                  setBalanceRange("");
                  setRegistered("");
                  setRegisteredRange({});
                  setPlayerTypeFilter("");
                  setAgentId(undefined);
                  setCurrentPage(1);
                  refetch();
                }}
                parentType={parentType}
                agentId={agentId}
                onChangeAgentId={setAgentId}
                agentsForSelector={agentsForSelector}
                showAgentFilter={!agentsOff && parentType !== 'DIRECT' && parentType !== 'ALL'}
                showPlayerTypeFilter={(parentType === 'ALL' || parentType === 'DIRECT') && !agentsOff}
                playerTypeFilter={playerTypeFilter}
                onChangePlayerTypeFilter={setPlayerTypeFilter}
              />
            </div>
          </div>
          {tabOptions.length > 0
            ? <div role="tabpanel" id={tabPanelId(VIEW_TABS, parentType)} aria-labelledby={tabId(VIEW_TABS, parentType)}>{table}</div>
            : table}
        </Card>

        <ActionsDrawer
          user={selectedUser}
          open={drawerOpen}
          onClose={closeDetails}
          onRefetch={() => refetch()}
          actions={selectedUser ? <PlayerQuickActions player={selectedUser as SearchPlayer} on={fromDrawer} /> : null}
        />
        {dialogs}
      </Page>
    </div>
  );
}
