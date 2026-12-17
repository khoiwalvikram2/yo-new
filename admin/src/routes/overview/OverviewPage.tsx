import { useState, useMemo, useEffect } from 'react';
import type { ReactNode } from 'react';
import clsx from 'clsx';
import { IconInfoCircle, IconShieldLock } from '@tabler/icons-react';
import { Notice } from '@/ui/components/Notice';
import { PageHeader } from '@/ui/components/PageHeader';
import { Tabs } from '@/ui/components/Tabs';
import { tabId, tabPanelId } from '@/ui/components/tabIds';
import { DuoIcon } from '@/ui/duotone/DuoIcon';
import { DASH_ICON } from '@/ui/duotone/meanings';
import { PlayersBento } from './components/bento/PlayersBento';
import { AgentsBento } from './components/bento/AgentsBento';
import { DrilldownProvider } from './components/DrilldownDialog';
import { DashboardHome } from './home/DashboardHome';
import { DashboardHead } from './home/DashboardHead';
import { useDashboardScope } from './home/useDashboardScope';
import dash from './dashboard.module.css';
import styles from './OverviewPage.module.css';
import { useDashboardStore } from '@/state/dashboardStore';
import { useAuthStore } from '@/shared/core/authStore';
import { RBACGuard } from '@/shared/core/RBACGuard';
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping';
import { useModulesOff } from '@/shared/core/moduleAccessStore';

/** Tab keys for dashboard segments */
const TAB_KEYS = ['overview', 'players', 'agents'] as const;
type TabKey = (typeof TAB_KEYS)[number];

/* The ids that tie a tab to the panel it controls. The strip derives its own half from the
   same prefix, so the two halves cannot drift apart. */
const TABS_ID_PREFIX = 'ov-dash';
const tabButtonId = (tab: TabKey) => tabId(TABS_ID_PREFIX, tab);
const panelId = (tab: TabKey) => tabPanelId(TABS_ID_PREFIX, tab);

/** Returns true if user can see the given dashboard tab (RBAC masking). */
function canViewDashboardTab(
  permissions: { domain: string; actions: string[] }[],
  tab: TabKey,
  modulesOff: readonly string[]
): boolean {
  if (tab === 'overview') return true; // Page guard already ensured overview.dashboard:view
  if (tab === 'players')
    return (
      hasPermissionWithNested(permissions, 'players.list', 'view') ||
      hasPermissionWithNested(permissions, 'users', 'read')
    );
  if (tab === 'agents')
    return (
      !modulesOff.includes('agents') &&
      (hasPermissionWithNested(permissions, 'agents.list', 'view') ||
      hasPermissionWithNested(permissions, 'agents', 'view') ||
      hasPermissionWithNested(permissions, 'agents', 'read'))
    );
  return false;
}

/* The tabs (the owner's pick of 2026-12-16): Overview, Players and Agents, each with its Solar icon in neutral ink. */
const TAB_OPTIONS_BASE: { value: TabKey; label: string; icon: ReactNode }[] = [
  { value: 'overview', label: 'Overview', icon: <DuoIcon name={DASH_ICON.chart} size={18} /> },
  { value: 'players', label: 'Players', icon: <DuoIcon name={DASH_ICON.players} size={18} /> },
  { value: 'agents', label: 'Agents', icon: <DuoIcon name={DASH_ICON.agents} size={18} /> },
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
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const refreshRelativeRange = useDashboardStore(s => s.refreshRelativeRange);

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

  /* A whitelabel's switched-off modules (owner 2026-12-10): with agents off there is no Agents tab. Listed as a
     dependency so a change re-renders the page. */
  const modulesOff = useModulesOff();
  const visibleTabs = useMemo(
    () => TAB_KEYS.filter(tab => canViewDashboardTab(permissions, tab, modulesOff)),
    [permissions, modulesOff]
  );
  const visibleTabOptions = useMemo(
    () => TAB_OPTIONS_BASE.filter(opt => visibleTabs.includes(opt.value)),
    [visibleTabs]
  );

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0]);
    }
  }, [visibleTabs, activeTab]);

  /* Where the figures come from: the toolbar's second line ("Players · <whitelabel>"). */
  const { scope, platformWide } = useDashboardScope();
  const tabLabel = TAB_OPTIONS_BASE.find(opt => opt.value === activeTab)?.label ?? 'Overview';

  /* Overview: Live and Performance zones (dashboard rethink, 2026-12-16); its card links reach the other tabs. Players
     and Agents: Bento tiles (the owner's mockup of 2026-12-16). Each panel is mounted only while its tab is open. */
  const panels: Record<TabKey, ReactNode> = {
    overview: <DashboardHome platformWide={platformWide} onTab={setActiveTab} />,
    players: <PlayersBento />,
    agents: <AgentsBento />,
  };

  return (
    <div className={clsx(dash.page, styles.pageRoot)}>
      {/* The kit's page head (.ph): no actions on any tab; the period sits in the tab row (Players, Agents) or in the
          Overview's Performance zone. */}
      <PageHeader title="Dashboard" sub={scope ? `${tabLabel} · ${scope}` : tabLabel} />

      <DashboardHead
        period={activeTab !== 'overview'}
        tabs={
          visibleTabOptions.length > 0 ? (
            <Tabs
              value={activeTab}
              items={visibleTabOptions}
              onChange={setActiveTab}
              label="Dashboard tabs"
              idPrefix={TABS_ID_PREFIX}
            />
          ) : null
        }
      />

      {/* "All whitelabels": the Overview says it in its own line; the other tabs say it here. */}
      {platformWide && activeTab !== 'overview' ? (
        <Notice icon={<IconInfoCircle size={18} stroke={1.75} />} className={styles.noticeBlock}>
          <strong>Platform-wide view</strong> — Aggregated across all whitelabels. Switch to Whitelabel mode for tenant-specific metrics.
        </Notice>
      ) : null}

      {visibleTabs.includes(activeTab) ? (
        <div role="tabpanel" id={panelId(activeTab)} aria-labelledby={tabButtonId(activeTab)}>
          {panels[activeTab]}
        </div>
      ) : null}
    </div>
  );
}
