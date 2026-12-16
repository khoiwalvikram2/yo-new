import {
  IconUsers,
  IconUserCheck,
  IconUserPlus,
  IconChartLine,
  IconCurrencyDollar,
  IconAlertTriangle,
  IconBell,
  IconInfoCircle,
} from '@tabler/icons-react';
import { Notice } from '@/ui/components/Notice';
import { Card } from '@/ui/components/Card';
import { ListRow } from '@/ui/components/ListRow';
import { useCurrency } from '@/shared/core/CurrencyContext';
import { useAuthStore } from '@/shared/core/authStore';
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping';
import { useModuleOn } from '@/shared/core/moduleAccessStore';
/* The Export Center's own whitelabel-context rule, from its small module rather than from
   ExportsPage, which is a large lazy chunk. */
import { useCanAccessExportCenterContext } from '../../reporting/exportCenterAccess';
import { KPICards } from './KPICards';
import { OperationsSections } from './OperationsSections';
import { BigBetsCard, TopRiskEventsCard } from './InsightCards';
import { DrillButton } from './DrilldownDialog';
import { RealtimeSnapshotCard } from './RealtimeSnapshotCard';
import { ExposureByMarketCard } from './ExposureByMarketCard';
import { RevenueBars } from './RevenueBars';
import { ReportsBanner } from './ReportsBanner';
import dash from '../dashboard.module.css';
import styles from '../OverviewPage.module.css';

/** The period KPIs the Details tab reads (overviewKPIs); every field may be missing. */
export interface DetailsKpis {
  liquidity?: number | null;
  exposure?: number | null;
  unmatchedOrders?: number | null;
  alerts?: unknown[] | null;
  totalPlayers?: number;
  activePlayers?: number | null;
  newPlayers?: number | null;
  totalDeposits?: number;
  totalWithdrawals?: number;
  netDeposits?: number;
  ftd?: number;
  ftdCount?: number;
  totalBets?: number;
}

const EMPTY_PERMISSIONS: { domain: string; actions: string[] }[] = [];

/** What the Overview tab used to hold before the mockup's dashboard took its place: the KPI row, revenue bars,
 *  operations sections, insight cards and the rail, then the reports band. `kpis`, `loading` and `error` are the
 *  page's own KPI query. */
export function DetailsTab({ kpis, loading, error }: { kpis?: DetailsKpis | null; loading: boolean; error: unknown }) {
  const permissions = useAuthStore(s => s.permissions) ?? EMPTY_PERMISSIONS;
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency();

  /* Each of the two links the tab adds is shown only where its destination opens. The
     exposure card (and its "View all") needs the Exposure Report's own gate. The reports band
     needs the Export Center's two: its permission, and the whitelabel-context rule its guard runs,
     so a Super Admin in core mode is not sent to a 403. The router mounts this page for admins
     only (adminRoute), so `permissions` is the list both pages' RBACGuards read. */
  const canViewExposure = hasPermissionWithNested(permissions, 'reporting.exposure', 'view');
  const exportCenterInContext = useCanAccessExportCenterContext();
  const canOpenExportCenter =
    exportCenterInContext && hasPermissionWithNested(permissions, 'reporting.exports', 'view');
  /* A whitelabel's switched-off modules (owner 2026-12-10): the open book is sports and matka only (casino records
     no payout), so with both off there is nothing to split; unmatched orders are sports exchange orders. */
  const sportsOn = useModuleOn('sports');
  const matkaOn = useModuleOn('matka');
  const showExposureCards = canViewExposure && (sportsOn || matkaOn);

  return (
    <>
      {/* KPI Cards: straight under the tabs, as the kit's dashboard sets its .stats row; the heading
          that floated above them is the section's name for assistive tech only. */}
      <section aria-label="Financial performance">
        <KPICards />
      </section>

      {kpis ? (
        /* The mockup's dashboard body (M:1753-1842): a two-column grid, then the reports band
           under it. The wide analytical cards sit in the left .gcol (2.2fr) and the compact rail
           in the right one (1fr), both stacking on the tab's 20px. .grid collapses to one column
           at 1279px (dashboard.module.css:461), where everything stacks in DOM order: Revenue,
           the operations sections and insight cards, then the rail's cards, then the band.

           The rail, top to bottom:
           - Real-time snapshot (M:1810-1817): what is happening now, on its own 10 s poll of
             Query.realtimeSnapshot. Players who placed a bet in the trailing window the server
             reports (there is no presence data), bets open now across sports, casino and matka,
             and deposit and withdrawal requests settled in the last hour. It shows when its
             reading was taken and wears the Live badge only while its latest poll succeeded.
           - Exposure by market (M:1819-1826): the open book now, one row per sport plus one for
             matka, on its own 15 s poll of Query.exposureByMarket. For any period ending today
             its rows add up to the Exposure figure in the next card; casino is in neither.
             Shown only with reporting.exposure:view.
           - Risk & Liquidity and Player Overview: this page's own period KPIs, on the snapshot's
             .snap row idiom.
           The two polling cards take no date range, so the period presets above do not move
           them.

           The band (M:1829-1842) sits inside this kpis-gated branch, next to the grid, so it
           cannot render above the grid and then jump down when the KPIs land. It is shown only
           when the Export Center it opens would let this user in. */
        <>
          <div className={dash.grid}>
            <div className={dash.gcol}>
              {/* The kit's Revenue panel (2026-10-29): gross revenue by day, week or month, its latest bar red.
                  Its own query and window, like the rail's cards. */}
              <RevenueBars />

              {/* The owner's operations sections (2026-10-29), in place of Advanced Analytics: money in and
                  out (or chips, for a credit whitelabel), pending actions, player activity, registrations,
                  balances and agents. Its own query; the period totals come from these KPIs. */}
              <OperationsSections kpis={kpis} />

              {/* The period's biggest bets and winners (Query.dashboardInsights). The credit scheme is on chips
                  since 2026-11-02, so there is no "near credit limit" card any more. */}
              <BigBetsCard />
            </div>

            <div className={dash.gcol}>
              {/* Beside the Revenue panel, as the kit pairs them (2026-10-29). Its own query and poll; hidden,
                  not replaced by a placeholder, for a user who cannot open the Exposure Report. */}
              {showExposureCards ? <ExposureByMarketCard /> : null}
              {/* The same open book by event and draw, largest first; the same permission. */}
              {showExposureCards ? <TopRiskEventsCard /> : null}
              {/* Then the live snapshot (M:1810). It runs its own query and poll. */}
              <RealtimeSnapshotCard />
              <Card title="Risk & Liquidity" body="flush">
                <ul className={styles.rowListInset}>
                  <ListRow
                    variant="stat"
                    accent="green"
                    icon={<IconCurrencyDollar size={16} stroke={1.75} />}
                    label="Liquidity"
                    sub="Available"
                    value={formatAmount(convertFromWhitelabelCurrency(Number(kpis.liquidity ?? 0)))}
                  />
                  <ListRow
                    variant="stat"
                    accent="amber"
                    icon={<IconChartLine size={16} stroke={1.75} />}
                    label="Exposure"
                    sub="Total risk"
                    value={<DrillButton drill={{ kind: 'bets', arg: 'exposure', title: 'Open bets (exposure)' }}>{formatAmount(convertFromWhitelabelCurrency(Number(kpis.exposure ?? 0)))}</DrillButton>}
                  />
                  {sportsOn ? (
                    <ListRow
                      variant="stat"
                      accent="rose"
                      icon={<IconAlertTriangle size={16} stroke={1.75} />}
                      label="Unmatched"
                      sub="Orders"
                      value={<DrillButton drill={{ kind: 'bets', arg: 'unmatched', title: 'Unmatched bets' }}>{(kpis.unmatchedOrders ?? 0).toLocaleString()}</DrillButton>}
                    />
                  ) : null}
                  <ListRow
                    variant="stat"
                    accent="violet"
                    icon={<IconBell size={16} stroke={1.75} />}
                    label="Alerts"
                    sub="Active"
                    value={String(kpis.alerts?.length ?? 0)}
                  />
                </ul>
              </Card>
              <Card title="Player Overview" body="flush">
                <ul className={styles.rowListInset}>
                  <ListRow
                    variant="stat"
                    accent="blue"
                    icon={<IconUsers size={16} stroke={1.75} />}
                    label="Total Players"
                    value={<DrillButton drill={{ kind: 'players', title: 'All players' }}>{(kpis.totalPlayers ?? 0).toLocaleString()}</DrillButton>}
                  />
                  <ListRow
                    variant="stat"
                    accent="green"
                    icon={<IconUserCheck size={16} stroke={1.75} />}
                    label="Active Players"
                    value={(kpis.activePlayers ?? 0).toLocaleString()}
                  />
                  <ListRow
                    variant="stat"
                    accent="violet"
                    icon={<IconUserPlus size={16} stroke={1.75} />}
                    label="New Players"
                    value={<DrillButton drill={{ kind: 'players', arg: 'registered:period', title: 'New players' }}>{(kpis.newPlayers ?? 0).toLocaleString()}</DrillButton>}
                  />
                </ul>
              </Card>
            </div>
          </div>
          {/* A direct child of the tab's .stack, so its 20px gap is the mockup's margin-top. */}
          {canOpenExportCenter ? <ReportsBanner /> : null}
        </>
      ) : !loading && !error ? (
        <Notice tone="info" icon={<IconInfoCircle size={18} stroke={1.75} />}>
          Advanced analytics unavailable for this range.
        </Notice>
      ) : null}
    </>
  );
}
