// Page stylesheets (relative to admin/src/) that still break the page rules in cssRules.ts: a weight past 600
// or a pixel font size. scripts/migrate-page-css.ts moved every other page over (2026-12-05: routes/, then
// modules/, shared/, components/ and the Overview); a file leaves this list once it passes.
export const PAGE_CSS_PENDING: readonly string[] = [
  // Payments and Players: their own tasks rebuild these pages.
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
