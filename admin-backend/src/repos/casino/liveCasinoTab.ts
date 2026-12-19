/**
 * The admin's Live Casino tab (owner 2026-12-19): the admin has no Casino tab any more; its games and categories sit
 * on the Live Casino tab, as the player panels' Live Casino page already shows them. The data keeps main_category
 * 'casino' (provider imports and the category generator still write it), so every admin read of a tab goes through
 * here: live_casino reads live_casino and casino, casino and slots read only themselves.
 */
import { inArray, type AnyColumn, type SQL } from 'drizzle-orm'

export type CasinoMainCategory = 'live_casino' | 'casino' | 'slots'

/** The main categories one admin tab reads. */
export function mainCategoryMembers(category: CasinoMainCategory): CasinoMainCategory[] {
  return category === 'live_casino' ? ['live_casino', 'casino'] : [category]
}

/** The admin tab a category or game with this main category sits on. */
export function adminTabOf(category: CasinoMainCategory): CasinoMainCategory {
  return category === 'casino' ? 'live_casino' : category
}

/** `column` (a main_category column) is on the admin tab `category`. */
export function onMainCategory(column: AnyColumn, category: CasinoMainCategory): SQL {
  return inArray(column, mainCategoryMembers(category)) as SQL
}
