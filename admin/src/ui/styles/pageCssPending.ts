// Page stylesheets (relative to admin/src/) that still break the page rules in cssRules.ts: a weight past 600
// or a pixel font size. scripts/migrate-page-css.ts moved every other page over (2026-12-05); a file leaves this
// list once it passes.
export const PAGE_CSS_PENDING: readonly string[] = [
  // The Overview, Payments and Players: their own tasks rebuild these pages.
  'routes/overview/OverviewPage.module.css',
  'routes/overview/components/DashboardTabs.module.css',
  'routes/overview/components/DrilldownDialog.module.css',
  'routes/overview/components/ExposureByMarketCard.module.css',
  'routes/overview/components/FigureSection.module.css',
  'routes/overview/components/FinancialInsights.module.css',
  'routes/overview/components/InsightCards.module.css',
  'routes/overview/components/KpiCards.module.css',
  'routes/overview/components/ReportsBanner.module.css',
  'routes/overview/components/RevenueBars.module.css',
  'routes/overview/components/TabCharts.module.css',
  'routes/overview/components/charts.module.css',
  'routes/overview/dashboard.module.css',
  'routes/payments/DepositRequests.module.css',
  'routes/payments/PaymentMethodCreateEditPage.module.css',
  'routes/payments/PaymentMethodsListPage.module.css',
  'routes/payments/PayoutAccountApprovals.module.css',
  'routes/payments/PgSettingsPage.module.css',
  'routes/payments/WithdrawalRequests.module.css',
  'routes/payments/components/DepositRequestsProof.module.css',
  'routes/players/PlayersSearch.module.css',
  'routes/players/components/actionsDrawer/PlayerDomainControls.module.css',
  'routes/players/profile/[playerId]/PlayerProfile.module.css',
  'routes/players/profile/[playerId]/components/PlayerBets.module.css',
]
