import { and, eq, inArray, notInArray, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  casinoApiProviders,
  casinoGames,
  casinoVendors,
  whitelabelCasinoGameSettings,
  whitelabelCasinoGameSuperAdminOverride,
} from '../db/schema/casino.js'
import { casinoBets } from '../db/schema/casinoBets.js'
import { switchOffProviderForTenantsWithoutSetting } from './defaultOffProviders.js'
import { PGA_PROVIDER_KEY, PGA_PROVIDER_NAME, type PgaGameRow } from './pgaCatalogue.js'

/**
 * The write half of `scripts/seedPgaCasino.ts`, the same shape as the QTech sync: every write is an
 * upsert on a real unique index (casino_api_providers.key, casino_vendors.slug, casino_games
 * (api_provider_id, external_id), whitelabel_* (tenant, subject)), so a re-run refreshes in place.
 */

type Database = Pick<NodePgDatabase<any>, 'select' | 'insert' | 'update' | 'delete' | 'execute'>

const BATCH_SIZE = 500

export type PgaSyncResult = {
  providerId: number
  switchedOff: string[]
  vendors: number
  inserted: number
  updated: number
  skipped: string[]
  /** Games PGA no longer lists that were removed from the database (deleteMissing; none of them had a bet). */
  deleted: number
  deactivated: number
  tenantGameRowsAdded: number
  before: { games: number; active: number }
  after: { games: number; active: number }
}

/** Find-or-create the PGA provider row. An existing row keeps its name and status. */
export async function ensurePgaProvider(database: Database): Promise<number> {
  await database
    .insert(casinoApiProviders)
    .values({ key: PGA_PROVIDER_KEY, name: PGA_PROVIDER_NAME, status: 'active' })
    .onConflictDoNothing({ target: casinoApiProviders.key })
  const [provider] = await database
    .select({ id: casinoApiProviders.id })
    .from(casinoApiProviders)
    .where(eq(casinoApiProviders.key, PGA_PROVIDER_KEY))
  if (!provider) throw new Error(`Provider '${PGA_PROVIDER_KEY}' could not be created`)
  return provider.id
}

async function counts(database: Database, providerId: number) {
  const [row] = await database
    .select({ games: sql<number>`count(*)::int`, active: sql<number>`count(*) filter (where ${casinoGames.isActive})::int` })
    .from(casinoGames)
    .where(eq(casinoGames.apiProviderId, providerId))
  return { games: Number(row?.games ?? 0), active: Number(row?.active ?? 0) }
}

/**
 * Remove the PGA games that are not in `listed` and that no bet points at (a move from the staging
 * catalogue to the production one leaves hundreds of them). A game with a bet is never removed here:
 * `casino_bets.game_id` keeps the history readable, so the caller switches that one off instead.
 *
 * The two per-whitelabel tables have no ON DELETE rule, so their rows go first; category links, VIP
 * tier rows and bet settings cascade. Likes / recents hold the external id as text and are read
 * through a join, so a leftover row simply matches nothing. Returns the number of games removed.
 */
async function deleteMissingUnplayedGames(database: Database, providerId: number, listed: string[]): Promise<number> {
  const gone = await database
    .select({ id: casinoGames.id })
    .from(casinoGames)
    .where(and(
      eq(casinoGames.apiProviderId, providerId),
      notInArray(casinoGames.externalId, listed),
      sql`NOT EXISTS (SELECT 1 FROM ${casinoBets} WHERE ${casinoBets.gameId} = ${casinoGames.id})`,
    ))
  const ids = gone.map((row) => row.id)
  let deleted = 0
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const batch = ids.slice(i, i + BATCH_SIZE)
    await database.delete(whitelabelCasinoGameSettings).where(inArray(whitelabelCasinoGameSettings.gameId, batch))
    await database.delete(whitelabelCasinoGameSuperAdminOverride).where(inArray(whitelabelCasinoGameSuperAdminOverride.gameId, batch))
    // A bet placed since the select makes this fail on the foreign key: the right outcome, nothing is lost.
    const rows = await database.delete(casinoGames).where(inArray(casinoGames.id, batch)).returning({ id: casinoGames.id })
    deleted += rows.length
  }
  return deleted
}

export async function syncPgaCatalogue(
  database: Database,
  games: PgaGameRow[],
  options: { deactivateMissing?: boolean; deleteMissing?: boolean; log?: (line: string) => void } = {},
): Promise<PgaSyncResult> {
  const log = options.log ?? (() => {})

  // 1+2. Provider, then PGA OFF for every whitelabel without a setting, BEFORE any game exists.
  const providerId = await ensurePgaProvider(database)
  const switchedOff = await switchOffProviderForTenantsWithoutSetting(database, providerId)
  log(`provider '${PGA_PROVIDER_KEY}' id=${providerId}; switched OFF for ${switchedOff.length} whitelabel(s) without a setting`)
  const before = await counts(database, providerId)

  // 3. Vendors. Only `pga-` slugs reach here, so the rows are PGA's own: follow an upstream rename.
  const vendorNames = new Map(games.map((g) => [g.vendorSlug, g.vendorName]))
  const vendorIdBySlug = new Map<string, number>()
  if (vendorNames.size > 0) {
    await database
      .insert(casinoVendors)
      .values([...vendorNames.entries()].map(([slug, name]) => ({ slug, name })))
      .onConflictDoUpdate({ target: casinoVendors.slug, set: { name: sql`excluded.name` } })
    const rows = await database
      .select({ id: casinoVendors.id, slug: casinoVendors.slug })
      .from(casinoVendors)
      .where(inArray(casinoVendors.slug, [...vendorNames.keys()]))
    for (const r of rows) vendorIdBySlug.set(r.slug, r.id)
  }
  log(`${vendorIdBySlug.size} vendor(s) resolved`)

  // 4. Games.
  let inserted = 0
  let updated = 0
  const skipped: string[] = []
  for (let i = 0; i < games.length; i += BATCH_SIZE) {
    const values: (typeof casinoGames.$inferInsert)[] = []
    for (const g of games.slice(i, i + BATCH_SIZE)) {
      const vendorId = vendorIdBySlug.get(g.vendorSlug)
      if (!vendorId) { skipped.push(`${g.externalId}: vendor ${g.vendorSlug} missing`); continue }
      values.push({
        apiProviderId: providerId,
        vendorId,
        mainCategory: g.mainCategory,
        externalId: g.externalId,
        name: g.name,
        slug: g.slug,
        thumbnailUrl: g.thumbnailUrl,
        rtp: g.rtp,
        features: g.features,
        isActive: true,
      })
    }
    if (values.length === 0) continue
    const rows = await database
      .insert(casinoGames)
      .values(values)
      .onConflictDoUpdate({
        target: [casinoGames.apiProviderId, casinoGames.externalId],
        set: {
          vendorId: sql`excluded.vendor_id`,
          mainCategory: sql`excluded.main_category`,
          name: sql`excluded.name`,
          slug: sql`excluded.slug`,
          // Enrichment: a re-sync may add detail, never erase it.
          thumbnailUrl: sql`coalesce(excluded.thumbnail_url, ${casinoGames.thumbnailUrl})`,
          rtp: sql`coalesce(excluded.rtp, ${casinoGames.rtp})`,
          features: sql`coalesce(excluded.features, ${casinoGames.features})`,
          // is_active is deliberately absent: a game an admin switched off stays off.
          updatedAt: sql`now()`,
        },
      })
      // Postgres leaves xmax 0 on a genuine insert and non-zero when ON CONFLICT updated the row.
      .returning({ inserted: sql<boolean>`(xmax = 0)` })
    for (const r of rows) {
      if (r.inserted) inserted++
      else updated++
    }
    log(`${Math.min(i + BATCH_SIZE, games.length)}/${games.length} games`)
  }

  // 5. Games PGA no longer lists. deleteMissing removes the ones no bet points at; whatever is left
  //    (a game with bets) is switched off, as deactivateMissing alone does for all of them.
  //    Soft by default: casino_bets, settings and category links all reference casino_games.id.
  let deleted = 0
  let deactivated = 0
  if (options.deleteMissing && games.length > 0) {
    deleted = await deleteMissingUnplayedGames(database, providerId, games.map((g) => g.externalId))
    log(`${deleted} unlisted game(s) with no bets removed`)
  }
  if ((options.deactivateMissing || options.deleteMissing) && games.length > 0) {
    const off = await database
      .update(casinoGames)
      .set({ isActive: false, updatedAt: sql`now()` })
      .where(and(
        eq(casinoGames.apiProviderId, providerId),
        eq(casinoGames.isActive, true),
        notInArray(casinoGames.externalId, games.map((g) => g.externalId)),
      ))
      .returning({ id: casinoGames.id })
    deactivated = off.length
  }

  // 6. Per-whitelabel game rows for missing pairs only. They cannot override the provider row: the
  //    player list and launch refuse on ANY enabled=false among provider, vendor and game settings.
  const linked = await database.execute(sql`
    INSERT INTO whitelabel_casino_game_settings (tenant_id, game_id, enabled)
    SELECT w.id, g.id, true
    FROM whitelabels w
    CROSS JOIN casino_games g
    WHERE g.api_provider_id = ${providerId}
    ON CONFLICT (tenant_id, game_id) DO NOTHING
  `)
  const tenantGameRowsAdded = Number((linked as { rowCount?: number | null }).rowCount ?? 0)

  // A whitelabel created while this ran, before its creation hook could see the provider.
  const late = await switchOffProviderForTenantsWithoutSetting(database, providerId)

  await database.update(casinoApiProviders).set({ lastSyncAt: sql`now()` }).where(eq(casinoApiProviders.id, providerId))
  const after = await counts(database, providerId)
  return {
    providerId,
    switchedOff: [...switchedOff, ...late],
    vendors: vendorIdBySlug.size,
    inserted,
    updated,
    skipped,
    deleted,
    deactivated,
    tenantGameRowsAdded,
    before,
    after,
  }
}
