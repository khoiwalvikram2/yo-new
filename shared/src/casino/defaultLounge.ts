import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { casinoCategories } from '../db/schema/casino.js'

/**
 * One home lounge per admin tab (owner 2026-12-28): the Live Casino tab reads main live_casino and casino, so a
 * lounge on each of them showed as two "Casino lounge" categories there.
 */
export const CASINO_LOUNGE_DEFAULT_CATEGORIES = (['live_casino', 'slots'] as const).map(mainCategory => ({
  mainCategory, type: 'lounge' as const, name: 'Casino lounge', slug: 'casino-lounge', order: 90,
}))

/** A newly created tenant starts with empty collections; no game is auto-assigned. */
export async function seedEmptyCasinoLounge(database: Pick<NodePgDatabase<any>, 'insert'>, tenantId: string) {
  await database.insert(casinoCategories).values(CASINO_LOUNGE_DEFAULT_CATEGORIES.map(category => ({
    ...category, tenantId, isActive: true,
  }))).onConflictDoNothing()
}
