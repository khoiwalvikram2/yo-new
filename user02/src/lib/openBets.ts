import type { AppFeatures } from './app-settings'

/**
 * Sports and Matka are the products whose bets stay open until a result: they carry exposure and fill My Bets.
 * Casino rounds settle at once. With both switched off, the panel shows no exposure figure and no My Bets
 * (owner 2026-12-05, asiaclub).
 */
export function hasOpenBetProducts(features: Pick<AppFeatures, 'sportsEnabled' | 'matkaEnabled'>): boolean {
  return Boolean(features.sportsEnabled || features.matkaEnabled)
}
