import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@apollo/client';
import { IconEye, IconRefresh } from '@tabler/icons-react';
import { useCurrency } from '@/shared/core/CurrencyContext';
import { useAuthStore } from '@/shared/core/authStore';
import { RBACGuard } from '@/shared/core/RBACGuard';
import { useModulesOff } from '@/shared/core/moduleAccessStore';
import { usePageEyebrow } from '@/shell/PageEyebrowContext';
import { useReportingDateFilter } from '@/modules/reporting/reportingDateFilter';
import { ReportingPeriodFilter } from '@/modules/reporting/ui/ReportingPeriodFilter';
import { Card } from '@/ui/components/Card';
import { DataTable, type DataTableColumn, type DataTableSort } from '@/ui/components/DataTable';
import { EmptyState } from '@/ui/components/EmptyState';
import { FilterBar } from '@/ui/components/FilterBar';
import { IconButton } from '@/ui/components/IconButton';
import { MenuItem } from '@/ui/components/Menu';
import { Notice } from '@/ui/components/Notice';
import { Page } from '@/ui/components/Page';
import { PageHeader } from '@/ui/components/PageHeader';
import { SearchField } from '@/ui/components/SearchField';
import { Stat } from '@/ui/components/Stat';
import { StatStrip } from '@/ui/components/StatStrip';
import { StatusPill } from '@/ui/components/StatusPill';
import { Tabs, type TabItem } from '@/ui/components/Tabs';
import { strokeFor } from '@/ui/components/icons';
import { tabId, tabPanelId } from '@/ui/components/tabIds';
import {
  PLAYER_ACTIVITY_DEFAULT_PAGE_SIZE,
  PLAYER_ACTIVITY_DOMAIN_LABELS,
  PLAYER_ACTIVITY_PAGE_SIZE_OPTIONS,
  collectBreakdownPlayerIds,
  collectPlayerActivityErrors,
  filterPlayerActivity,
  isPlayerActivitySortKey,
  mergePlayerActivity,
  paginatePlayerActivity,
  playerActivityEmptyText,
  playerActivityFilterCount,
  playerActivitySkips,
  playerActivityTotals,
  playerCountLabel,
  playerStatusLabel,
  playerStatusTone,
  resolveAllowedDomains,
  sortPlayerActivityPage,
  visiblePlayerActivityDomains,
  withDepositWithdrawal,
  type PlayerActivityData,
  type PlayerActivityDomain,
  type PlayerActivityRow,
} from './playerActivityReportModel';
import {
  CASINO_PLAYER_BREAKDOWN_QUERY,
  MATKA_PLAYER_BREAKDOWN_QUERY,
  PLAYER_ACTIVITY_DEPOSIT_WITHDRAWAL_STATS_QUERY,
  SPORTS_PLAYER_BREAKDOWN_QUERY,
  USERS_BY_IDS_QUERY,
} from './playerActivityReportQueries';
import { AmountWithCount, PlayerActivityDrawer } from './components/PlayerActivityDetails';
import styles from './PlayerActivityReportPage.module.css';

/* /reporting/players/activity on the kit (page migration C, W3 Task 123). The GraphQL documents live
   byte for byte in ./playerActivityReportQueries, the page logic in ./playerActivityReportModel; this
   file keeps the guard, the data hooks (moved verbatim) and the composition. */

const DOMAIN_TABS_ID = 'player-activity-domain';

export default function PlayerActivityReportPage() {
  return (
    <RBACGuard required={[{ domain: 'reporting.players-activity', actions: ['view'] }]} bypassForAgents>
      <PlayerActivityReportPageContent />
    </RBACGuard>
  );
}

function PlayerActivityReportPageContent() {
  const pageEyebrow = usePageEyebrow();
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency();

  const agent = useAuthStore((s) => s.agent);
  const isAgent = useAuthStore((s) => s.isAgent());
  const allowedDomains = useMemo(() => resolveAllowedDomains(agent?.allowedDomains), [agent?.allowedDomains]);

  const { dateFrom, dateTo, preset: datePreset, handleChange: handleDateChange, reset: resetDate } =
    useReportingDateFilter('allTime');
  const [activeTab, setActiveTab] = useState<PlayerActivityDomain>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(PLAYER_ACTIVITY_DEFAULT_PAGE_SIZE);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sort, setSort] = useState<DataTableSort | null>(null);
  const [detailsRow, setDetailsRow] = useState<PlayerActivityRow | null>(null);
  const detailsTriggerRef = useRef<HTMLElement | null>(null);
  const openDetails = (row: PlayerActivityRow, trigger?: HTMLElement) => {
    detailsTriggerRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setDetailsRow(row);
  };

  const filter = useMemo(() => ({ dateFrom, dateTo }), [dateFrom, dateTo]);

  // Agent login: only request domains the agent has access to (allowedDomains)
  // Nor a product switched off for the whitelabel (owner 2026-12-10).
  const modulesOff = useModulesOff();
  const { skipSports, skipCasino, skipMatka } = playerActivitySkips(activeTab, isAgent, allowedDomains, modulesOff);

  const { data: sportsData, loading: sportsLoading, error: sportsError, refetch: refetchSports } = useQuery(
    SPORTS_PLAYER_BREAKDOWN_QUERY,
    {
      variables: { filter },
      skip: skipSports,
      errorPolicy: 'all',
      fetchPolicy: 'network-only',
    }
  );

  const { data: casinoData, loading: casinoLoading, error: casinoError, refetch: refetchCasino } = useQuery(
    CASINO_PLAYER_BREAKDOWN_QUERY,
    {
      variables: { filter },
      skip: skipCasino,
      errorPolicy: 'all',
      fetchPolicy: 'network-only',
    }
  );

  const { data: matkaData, loading: matkaLoading, error: matkaError, refetch: refetchMatka } = useQuery(
    MATKA_PLAYER_BREAKDOWN_QUERY,
    {
      variables: { filter },
      skip: skipMatka,
      errorPolicy: 'all',
      fetchPolicy: 'network-only',
    }
  );

  /* The cards describe the players listed (the tab's breakdowns, then the search), so they are summed
     from those rows. The three domains' KPI documents and the dashboard's active-player count they
     read summed every domain whatever the tab and divided by the listed players (Avg 124,833 bets per
     player for one matka player: F-REP-16); they are no longer asked for. */

  // Extract player IDs from breakdown data (sports, casino, matka)
  const breakdownPlayerIds = useMemo(
    () => collectBreakdownPlayerIds(
      sportsData?.sportsPlayerBreakdown || [],
      casinoData?.casinoPlayerBreakdown || [],
      matkaData?.matkaPlayerBreakdown || [],
    ),
    [sportsData, casinoData, matkaData],
  );

  // Fetch user details for the specific players in the breakdown
  const { data: usersData, loading: usersLoading, error: usersError, refetch: refetchUsers } = useQuery(USERS_BY_IDS_QUERY, {
    variables: { ids: breakdownPlayerIds },
    skip: breakdownPlayerIds.length === 0,
    errorPolicy: 'all',
    fetchPolicy: 'network-only',
  });

  const players = useMemo(
    (): PlayerActivityData[] => mergePlayerActivity(
      sportsData?.sportsPlayerBreakdown || [],
      casinoData?.casinoPlayerBreakdown || [],
      matkaData?.matkaPlayerBreakdown || [],
      usersData?.usersByIds || [],
      dateFrom,
      dateTo,
    ),
    [sportsData, casinoData, matkaData, usersData, dateFrom, dateTo],
  );

  const playerIds = useMemo(() => players.map((p) => String(p.playerId)), [players]);

  const { data: depositWithdrawalData, loading: depositWithdrawalLoading, error: depositWithdrawalError, refetch: refetchDepositWithdrawal } = useQuery(
    PLAYER_ACTIVITY_DEPOSIT_WITHDRAWAL_STATS_QUERY,
    {
      variables: { ids: playerIds, dateFrom, dateTo },
      skip: playerIds.length === 0,
      errorPolicy: 'all',
      fetchPolicy: 'network-only',
    }
  );

  const queryErrors = useMemo(
    () => collectPlayerActivityErrors(
      {
        sports: sportsError,
        casino: casinoError,
        matka: matkaError,
        users: usersError,
        depositWithdrawal: depositWithdrawalError,
      },
      { skipSports, skipCasino, skipMatka },
    ),
    [sportsError, casinoError, matkaError, usersError, depositWithdrawalError, skipSports, skipCasino, skipMatka],
  );

  const playersWithDepositWithdrawal = useMemo(
    (): PlayerActivityRow[] => withDepositWithdrawal(
      players,
      depositWithdrawalData?.playerActivityDepositWithdrawalStats ?? [],
    ),
    [players, depositWithdrawalData],
  );

  const isLoading = sportsLoading || casinoLoading || matkaLoading || usersLoading || depositWithdrawalLoading;

  // Filter players by search query
  const filteredPlayers = useMemo(
    () => filterPlayerActivity(playersWithDepositWithdrawal, searchQuery),
    [playersWithDepositWithdrawal, searchQuery],
  );

  const totals = useMemo(() => playerActivityTotals(filteredPlayers), [filteredPlayers]);

  const money = (value: number) => formatAmount(convertFromWhitelabelCurrency(value));

  /* The columns an operator scans first (owner, 2026-12-16); the rest of the record is in the row's
     details drawer. `sort: true` hands sorting to the page, which sorts only the rows on the current
     page, as the antd table did. */
  const columns: DataTableColumn<PlayerActivityRow>[] = [
    {
      key: 'playerUsername',
      header: 'Player',
      emphasis: 'key',
      sort: true,
      cell: (r) => (
        <span className={styles.stack}>
          <span>{r.playerUsername}</span>
          {r.name ? <span className={styles.secondary}>{r.name}</span> : null}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) =>
        r.status ? <StatusPill tone={playerStatusTone(r.status)}>{playerStatusLabel(r.status)}</StatusPill> : '—',
    },
    {
      key: 'rangeDeposit',
      header: 'Deposits (period)',
      align: 'right',
      sort: true,
      cell: (r) => <AmountWithCount amount={r.rangeDepositAmount} count={r.rangeDepositCount} flow="in" money={money} />,
    },
    {
      key: 'rangeWithdraw',
      header: 'Withdrawals (period)',
      align: 'right',
      sort: true,
      cell: (r) => <AmountWithCount amount={r.rangeWithdrawalAmount} count={r.rangeWithdrawalCount} flow="out" money={money} />,
    },
    {
      key: 'totalBets',
      header: 'Total bets',
      align: 'right',
      sort: true,
      cell: (r) => <span className={styles.strong}>{r.totalBets.toLocaleString()}</span>,
    },
    {
      key: 'totalStakes',
      header: 'Total stakes',
      align: 'right',
      sort: true,
      cell: (r) => <span className={styles.strong}>{money(r.totalStakes)}</span>,
    },
    {
      key: 'grossGamingRevenue',
      header: 'GGR',
      align: 'right',
      sort: true,
      // the house's result: a gain green, a loss red, the sign also in words for assistive tech
      cell: (r) => {
        const ggr = r.grossGamingRevenue ?? 0;
        return ggr === 0 ? <span className={styles.zero}>{money(0)}</span> : (
          <span className={ggr > 0 ? styles.gain : styles.loss}>
            <span className={styles.srOnly}>{ggr > 0 ? 'House gain ' : 'House loss '}</span>
            {money(ggr)}
          </span>
        );
      },
    },
  ];

  const handleRefresh = () => {
    if (activeTab === 'sports' || activeTab === 'all') refetchSports();
    if (activeTab === 'casino' || activeTab === 'all') refetchCasino();
    if (activeTab === 'matka' || activeTab === 'all') refetchMatka();
    refetchUsers();
    refetchDepositWithdrawal();
  };

  // Paginate players, then sort the page (the antd table sorted only the slice it was given)
  const paginatedPlayers = useMemo(
    () => paginatePlayerActivity(filteredPlayers, currentPage, pageSize),
    [filteredPlayers, currentPage, pageSize],
  );
  const sortedPagePlayers = useMemo(
    () => sortPlayerActivityPage(
      paginatedPlayers,
      sort && isPlayerActivitySortKey(sort.key) ? { key: sort.key, dir: sort.dir } : null,
    ),
    [paginatedPlayers, sort],
  );

  const activeFiltersCount = playerActivityFilterCount(searchQuery, datePreset);

  // Filter domain tabs based on agent's allowedDomains
  const tabItems = useMemo(
    (): TabItem<PlayerActivityDomain>[] =>
      visiblePlayerActivityDomains(isAgent, allowedDomains, modulesOff).map((domain) => ({
        value: domain,
        label: PLAYER_ACTIVITY_DOMAIN_LABELS[domain],
      })),
    [isAgent, allowedDomains, modulesOff],
  );

  const handleClearFilters = () => {
    setSearchQuery('');
    resetDate();
    setCurrentPage(1);
  };

  return (
    <Page maxWidth="wide">
      <PageHeader
        title="Player activity report"
        sub={pageEyebrow ? `${pageEyebrow} · ${playerCountLabel(filteredPlayers.length)}` : playerCountLabel(filteredPlayers.length)}
        menu={(
          <MenuItem icon={<IconRefresh size={16} stroke={strokeFor(16)} />} onSelect={handleRefresh}>
            Refresh
          </MenuItem>
        )}
      />

      <div className={styles.content}>
        <StatStrip label="Player activity statistics">
          <Stat variant="bare" label="Active players" value={totals.totalPlayers} note={`${paginatedPlayers.length} showing`} />
          <Stat
            variant="bare"
            label="Total bets"
            value={totals.totalBets.toLocaleString()}
            note={`Avg: ${totals.avgBetsPerPlayer.toFixed(1)}/player`}
          />
          <Stat
            variant="bare"
            label="Total stakes"
            value={money(totals.totalStakes)}
            note={filteredPlayers.length > 0 ? `Avg: ${money(totals.totalStakes / filteredPlayers.length)}` : '—'}
          />
          <Stat variant="bare" label="Avg bets/player" value={totals.avgBetsPerPlayer.toFixed(1)} />
        </StatStrip>

        {queryErrors.length > 0 ? (
          <Notice tone="error" title="Failed to load some data" live="assertive">
            {queryErrors.join(' ')}
          </Notice>
        ) : null}

        {/* The page grammar: the one table card repeats no title (the count is the toolbar's second line); the search,
            the period and the domain tabs sit in its head. */}
        <Card className={styles.tableCard} body="table" aria-label="Player activity">
          <div className={styles.cardHead}>
            <FilterBar
              activeCount={activeFiltersCount}
              onClearAll={handleClearFilters}
              search={(
                <SearchField
                  label="Search players"
                  placeholder="Username, name, email, phone or ID"
                  size="sm"
                  value={searchQuery}
                  onChange={(value) => {
                    setSearchQuery(value);
                    setCurrentPage(1);
                  }}
                />
              )}
            >
              <ReportingPeriodFilter
                dateFrom={dateFrom}
                dateTo={dateTo}
                preset={datePreset}
                onChange={(f, t, p) => {
                  handleDateChange(f, t, p);
                  setCurrentPage(1);
                }}
              />
            </FilterBar>
            <Tabs
              variant="segmented"
              label="Domain"
              idPrefix={DOMAIN_TABS_ID}
              size="sm"
              value={activeTab}
              items={tabItems}
              onChange={(value) => {
                setActiveTab(value);
                setCurrentPage(1);
              }}
            />
          </div>
          <div
            className={styles.panel}
            role="tabpanel"
            id={tabPanelId(DOMAIN_TABS_ID, activeTab)}
            aria-labelledby={tabId(DOMAIN_TABS_ID, activeTab)}
          >
            <DataTable
              label="Player activity"
              rows={sortedPagePlayers}
              rowKey={(r) => String(r.playerId)}
              columns={columns}
              onRowActivate={openDetails}
              openRowKey={detailsRow ? String(detailsRow.playerId) : undefined}
              rowActions={(r) => ({
                primary: (
                  <IconButton
                    size="sm"
                    label={`View details for ${r.playerUsername}`}
                    icon={<IconEye size={15} stroke={strokeFor(15)} />}
                    onClick={(event) => openDetails(r, event.currentTarget)}
                  />
                ),
              })}
              card={(r) => ({
                title: r.playerUsername,
                value: money(r.totalStakes),
                meta: `${r.totalBets.toLocaleString()} bets · GGR ${money(r.grossGamingRevenue ?? 0)}`,
              })}
              state={isLoading ? 'loading' : 'ready'}
              empty={<EmptyState inset="none" title={playerActivityEmptyText(filteredPlayers.length, isLoading)} />}
              sort={sort}
              onSortChange={setSort}
              pagination={{
                current: currentPage,
                pageSize,
                total: filteredPlayers.length,
                onChange: setCurrentPage,
                onPageSizeChange: setPageSize,
                itemName: 'players',
                pageSizeOptions: PLAYER_ACTIVITY_PAGE_SIZE_OPTIONS,
                formatSummary: ({ total }) => `Total ${total} players`,
                variant: 'embedded',
              }}
            />
          </div>
        </Card>
      </div>

      <PlayerActivityDrawer
        row={detailsRow}
        open={detailsRow !== null}
        onClose={() => setDetailsRow(null)}
        money={money}
        restoreFocusTo={detailsTriggerRef}
      />
    </Page>
  );
}

