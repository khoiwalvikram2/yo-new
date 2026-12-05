import { useState, useMemo, useEffect, useCallback, Suspense } from 'react';
import type { ReactNode } from 'react';
import clsx from 'clsx';
/* The mockup's .card-head is a title over an optional sub (M:857-866) with no icon slot, so
   the per-section glyphs SectionHeader used to carry have no home here. The icons that remain
   are the ones the mockup does specify: a .stile in a snapshot row and a .ftile in a feed row. */
import {
  IconRefresh,
  IconChartPie,
  IconTrophy,
  IconClock,
  IconUsers,
  IconChartLine,
  IconInfoCircle,
  IconAlertCircle,
  IconShieldLock,
} from '@tabler/icons-react';
import { Spinner } from '@/ui/components/Spinner';
import { LoadingState } from '@/ui/components/LoadingState';
import { Notice } from '@/ui/components/Notice';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { PageHeader } from '@/ui/components/PageHeader';
import { Tabs } from '@/ui/components/Tabs';
import { tabId, tabPanelId } from '@/ui/components/tabIds';
import { PeriodSheet } from './components/PeriodSheet';
import { DetailsTab } from './components/DetailsTab';
import { BonusAnalysisSection, CasinoProvidersCard } from './components/FinancialInsights';
import { PlayersTab } from './components/PlayersTab';
import { FinancialTab } from './components/FinancialTab';
import { AgentsTab } from './components/AgentsTab';
import { TimeTab } from './components/TimeTab';
import { DrilldownProvider } from './components/DrilldownDialog';
import { DashboardHome } from './home/DashboardHome';
import { DashboardHead } from './home/DashboardHead';
import { useDashboardScope } from './home/useDashboardScope';
import { useTabLeftOut } from './home/useTabLeftOut';
import { ChartGapsContext, useChartGaps } from './home/chartGaps';
import { LeftOutNotice, UnreadNotice } from './home/LeftOutNotice';
/* Only the trigger: the three Financial charts render their own ChartDialog, so that it redraws
   the data they have already fetched rather than mounting a second polling query in here. */
import { lazyWithRetry } from '@/shared/utils/lazyWithRetry';
import dash from './dashboard.module.css';
import styles from './OverviewPage.module.css';

const FinancialSummaryTable = lazyWithRetry(() => import('./components/FinancialSummaryTable').then(m => ({ default: m.FinancialSummaryTable })));
const TopPlayersTable = lazyWithRetry(() => import('./components/TopPlayersTable').then(m => ({ default: m.TopPlayersTable })));


function ChartFallback({ height }: { height?: number }) {
  if (height !== undefined) return <LoadingState height={height} label="Loading chart" />;
  return (
    <div className={styles.chartFallback}>
      <Spinner size="md" label="Loading chart" />
    </div>
  );
}
import { useQuery, useApolloClient } from '@apollo/client';
import { DASHBOARD_KPIS_QUERY } from './graphql';
import { useDashboardStore } from '@/state/dashboardStore';
import { useAuthStore } from '@/shared/core/authStore';
import { RBACGuard } from '@/shared/core/RBACGuard';
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping';

/** Tab keys for dashboard segments */
const TAB_KEYS = ['overview', 'details', 'players', 'financial', 'agents', 'time'] as const;
type TabKey = (typeof TAB_KEYS)[number];

/* The ids that tie a tab to the panel it controls. The strip derives its own half from the
   same prefix, so the two halves cannot drift apart. */
const TABS_ID_PREFIX = 'ov-dash';
const tabButtonId = (tab: TabKey) => tabId(TABS_ID_PREFIX, tab);
const panelId = (tab: TabKey) => tabPanelId(TABS_ID_PREFIX, tab);

/** Returns true if user can see the given dashboard tab (RBAC masking). */
function canViewDashboardTab(
  permissions: { domain: string; actions: string[] }[],
  tab: TabKey
): boolean {
  if (tab === 'overview' || tab === 'details') return true; // Page guard already ensured overview.dashboard:view
  if (tab === 'players')
    return (
      hasPermissionWithNested(permissions, 'players.list', 'view') ||
      hasPermissionWithNested(permissions, 'users', 'read')
    );
  if (tab === 'financial')
    return (
      hasPermissionWithNested(permissions, 'reporting', 'read') ||
      hasPermissionWithNested(permissions, 'finance', 'read')
    );
  if (tab === 'agents')
    return (
      hasPermissionWithNested(permissions, 'agents.list', 'view') ||
      hasPermissionWithNested(permissions, 'agents', 'view') ||
      hasPermissionWithNested(permissions, 'agents', 'read')
    );
  if (tab === 'time')
    return (
      hasPermissionWithNested(permissions, 'reporting', 'read') ||
      hasPermissionWithNested(permissions, 'finance', 'read')
    );
  return false;
}

/* The five tabs, same order and same copy. The Font Awesome glyphs are gone and with them the
   four hardcoded hex values they were tinted with: a .seg button's glyph takes the button's own
   colour, so it moves through --ink-2 / --ink / --acc-on with the label as the mockup intends,
   and nothing on this row paints a colour of its own any more. */
const TAB_OPTIONS_BASE: { value: TabKey; label: string; icon: ReactNode }[] = [
  { value: 'overview', label: 'Overview', icon: <IconChartPie size={15} stroke={1.75} /> },
  { value: 'details', label: 'Details', icon: <IconChartLine size={15} stroke={1.75} /> },
  { value: 'players', label: 'Players', icon: <IconUsers size={15} stroke={1.75} /> },
  { value: 'financial', label: 'Financial', icon: <IconChartLine size={15} stroke={1.75} /> },
  { value: 'agents', label: 'Agents', icon: <IconTrophy size={15} stroke={1.75} /> },
  { value: 'time', label: 'Time', icon: <IconClock size={15} stroke={1.75} /> },
];

const EMPTY_PERMISSIONS: { domain: string; actions: string[] }[] = [];

export default function OverviewPage() {
  return (
    <RBACGuard
      required={[{ domain: 'overview.dashboard', actions: ['view'] }]}
      fallback={
        <div className={clsx(dash.page, styles.pageRoot)}>
          <Notice
            tone="warn"
            icon={<IconShieldLock size={18} stroke={1.75} />}
            title="Access denied"
          >
            You do not have permission to view the dashboard. Required: overview.dashboard (view).
          </Notice>
        </div>
      }
    >
      <DashboardDrilldowns>
        <OverviewPageContent />
      </DashboardDrilldowns>
    </RBACGuard>
  );
}

/* Every figure that stands for a list opens it in a modal (the owner's ask, 2026-10-29). Not for an
   agent's session: the drill-down query is admin-only, so an agent's figures stay plain. */
function DashboardDrilldowns({ children }: { children: ReactNode }) {
  const isAgent = Boolean(useAuthStore(s => s.agent));
  return <DrilldownProvider enabled={!isAgent}>{children}</DrilldownProvider>;
}

function OverviewPageContent() {
  const permissions = useAuthStore(s => s.permissions) ?? EMPTY_PERMISSIONS;
  /* The shell names the section the page opens in (the dashboard keeps "Analytics" inside the merged
     Trading panel); the page's own word stands in outside the shell. */
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const { getDateRangeForQuery, refreshRelativeRange } = useDashboardStore();
  const dateRange = getDateRangeForQuery();

  /* A relative preset names a window on the IST clock, so the page keeps it on the clock: once
     on mount (in-app navigation keeps the store, and its dates, from an earlier visit), every
     minute, and on returning to the tab. Without it a board left on "Today" past midnight kept
     querying yesterday while the topbar clock showed the new day. Same-day calls are no-ops that
     keep the store's identity, so nothing re-renders or refetches. The reload path is covered
     by the store's persist merge. */
  useEffect(() => {
    refreshRelativeRange();
    const timer = window.setInterval(refreshRelativeRange, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshRelativeRange();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshRelativeRange]);

  const visibleTabs = useMemo(
    () => TAB_KEYS.filter(tab => canViewDashboardTab(permissions, tab)),
    [permissions]
  );
  const visibleTabOptions = useMemo(
    () => TAB_OPTIONS_BASE.filter(opt => visibleTabs.includes(opt.value)).map(opt => ({ ...opt })),
    [visibleTabs]
  );

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0]);
    }
  }, [visibleTabs, activeTab]);
  const apolloClient = useApolloClient();
  const [refreshing, setRefreshing] = useState(false);

  const { data, error, loading } = useQuery(DASHBOARD_KPIS_QUERY, {
    variables: { dateRange },
    pollInterval: 60000,
    errorPolicy: 'all',
    fetchPolicy: 'cache-and-network',
  });

  const handleRefreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      await apolloClient.refetchQueries({ include: 'active' });
    } finally {
      setRefreshing(false);
    }
  }, [apolloClient]);

  const kpis = data?.overviewKPIs;
  /* Where the figures come from: the toolbar's second line ("Overview · <whitelabel>"), and the dashboard's
     date line on phones, where the toolbar hides that line. */
  const { scope, platformWide } = useDashboardScope();
  /* What the Details or Financial tab's figures miss: the whitelabels left out ("All whitelabels") and the parts
     that could not be read, with what the tab's charts report for their own windows (chartGaps). */
  const charts = useChartGaps();
  const tabGaps = useTabLeftOut(activeTab, kpis, charts.gaps);

  /* The dashboard the owner chose (the mockup's): a few cards that carry the number only. What the Overview
     used to hold, the KPI row, revenue bars, operations sections and the rail, moved to the Details tab. */
  const overviewTabContent = (
    <div role="tabpanel" id={panelId('overview')} aria-labelledby={tabButtonId('overview')}>
      <DashboardHome platformWide={platformWide} />
    </div>
  );

  const detailsTabContent = (
    <div
      className={styles.stack}
      role="tabpanel"
      id={panelId('details')}
      aria-labelledby={tabButtonId('details')}
    >
      <DetailsTab kpis={kpis} loading={loading} error={error} />
    </div>
  );

  /* The Players, Financial, Agents and Time tabs were rebuilt on real data (the owner's redesign,
     2026-10-29); each tab component explains its cards. The Players tab ends with the balance table,
     moved here from Financial: it ranks players, not money. */
  const playersTabContent = (
    <div
      className={styles.stack}
      role="tabpanel"
      id={panelId('players')}
      aria-labelledby={tabButtonId('players')}
    >
      <PlayersTab />
      <Card title="Top Players by Balance" body="table">
        <Suspense fallback={<ChartFallback />}>
          <TopPlayersTable />
        </Suspense>
      </Card>
    </div>
  );

  const financialTabContent = (
    <div
      className={styles.stack}
      role="tabpanel"
      id={panelId('financial')}
      aria-labelledby={tabButtonId('financial')}
    >
      <FinancialTab kpis={kpis} />
      {/* Shared Table/DataTable own the horizontal gutter and overflow cue; Card's table body
          supplies only the closing inset, so no nested card or duplicate padding is introduced. */}
      <Card title="Financial Summary" body="table">
        <Suspense fallback={<ChartFallback />}>
          <FinancialSummaryTable />
        </Suspense>
      </Card>
      {/* Casino P&L per provider, and the bonus spend against GGR (from the period's KPIs). */}
      <CasinoProvidersCard />
      <BonusAnalysisSection ggr={kpis?.ggr} />
    </div>
  );

  const agentsTabContent = (
    <div
      className={styles.stack}
      role="tabpanel"
      id={panelId('agents')}
      aria-labelledby={tabButtonId('agents')}
    >
      <AgentsTab />
    </div>
  );

  const timeTabContent = (
    <div
      className={styles.stack}
      role="tabpanel"
      id={panelId('time')}
      aria-labelledby={tabButtonId('time')}
    >
      <TimeTab />
    </div>
  );

  const accountName = useAuthStore(s => s.user?.name ?? s.agent?.username);

  const refreshBusy = refreshing || loading;

  return (
    <div className={clsx(dash.page, styles.pageRoot)}>
      {/* The kit's page head (.ph): the bar every admin page opens with. Its actions are the period
          button and Refresh. The button states the applied range and its preset and opens the presets,
          a calendar and Apply — a bottom sheet on a phone, a popover otherwise (PeriodSheet, the
          owner's pick of 2026-11-18; it replaced a range button, its popover and a four-preset
          segmented control). On a phone the button takes the row beside Refresh. */}
      <PageHeader
        title="Dashboard"
        sub={scope ? `Overview · ${scope}` : 'Overview'}
        /* The dashboard tab keeps its period in the page (Today / 7 days / 30 days) and polls by itself, so the
           toolbar shows no actions there, as in the mockup; the other tabs keep the period button and Refresh. */
        actions={activeTab === 'overview' ? undefined : (
          <div className={styles.headActions}>
            <PeriodSheet className={styles.rangeButton} />
            <Button
              onClick={handleRefreshAll}
              loading={refreshBusy}
              icon={<IconRefresh size={16} stroke={1.75} />}
            >
              <span className={styles.refreshLabel}>Refresh</span>
            </Button>
          </div>
        )}
      />

      {/* The greeting, the period control and (quietly) the tab row, over every tab. */}
      <DashboardHead
        name={accountName}
        scope={scope}
        period={activeTab === 'overview'}
        tabs={
          visibleTabOptions.length > 0 ? (
            <Tabs
              size="sm"
              value={activeTab}
              items={visibleTabOptions}
              onChange={setActiveTab}
              label="Dashboard tabs"
              idPrefix={TABS_ID_PREFIX}
            />
          ) : null
        }
      />

      {/* Core Mode Info: the dashboard tab says it in the toolbar's second line ("Overview · All whitelabels").
          A tab whose totals leave a whitelabel out names it instead of calling them all whitelabels. */}
      {platformWide && activeTab !== 'overview' && (tabGaps.leftOut.length > 0 ? (
        <LeftOutNotice names={tabGaps.leftOut} className={styles.noticeBlock} />
      ) : (
        <Notice
          icon={<IconInfoCircle size={18} stroke={1.75} />}
          className={styles.noticeBlock}
        >
          <strong>Platform-wide view</strong> — Aggregated across all whitelabels. Switch to Whitelabel mode for tenant-specific metrics.
        </Notice>
      ))}
      {activeTab !== 'overview' && <UnreadNotice parts={tabGaps.unread} className={styles.noticeBlock} />}

      {/* The dashboard tab's cards say it in place (M2); the other tabs read these KPIs as a whole. */}
      {error && !data && activeTab !== 'overview' && (
        <Notice
          tone="error"
          icon={<IconAlertCircle size={18} stroke={1.75} />}
          title="Failed to Load"
          className={styles.noticeBlock}
          live="polite"
        >
          {error.message}
        </Notice>
      )}

      {/* Tab Content: its charts report what their own windows leave out to the line above. */}
      <ChartGapsContext.Provider value={charts.report}>
        {visibleTabs.includes('overview') && activeTab === 'overview' && overviewTabContent}
        {visibleTabs.includes('details') && activeTab === 'details' && detailsTabContent}
        {visibleTabs.includes('players') && activeTab === 'players' && playersTabContent}
        {visibleTabs.includes('financial') && activeTab === 'financial' && financialTabContent}
        {visibleTabs.includes('agents') && activeTab === 'agents' && agentsTabContent}
        {visibleTabs.includes('time') && activeTab === 'time' && timeTabContent}
      </ChartGapsContext.Provider>
    </div>
  );
}
