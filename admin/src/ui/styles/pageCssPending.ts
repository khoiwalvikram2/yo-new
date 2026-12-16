// Page stylesheets (relative to admin/src/) that still break the page rules in cssRules.ts: a weight past 600
// or a pixel font size. scripts/migrate-page-css.ts moved every other page over (2026-12-05: routes/, then
// modules/, shared/, components/ and the Overview); a file leaves this list once it passes.
export const PAGE_CSS_PENDING: readonly string[] = []
