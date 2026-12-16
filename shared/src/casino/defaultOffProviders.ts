import { eq, inArray } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { casinoApiProviders, whitelabelCasinoProviderSettings } from '../db/schema/casino.js'
import { whitelabels } from '../db/schema/whitelabel.js'
import { QTECH_PROVIDER_KEY } from './qtechCatalogue.js'
import { PGA_PROVIDER_KEY } from './pgaApi.js'

/**
 * Casino API providers that start switched OFF on every whitelabel until an admin enables them
 * (Casino -> Providers, `toggleWhitelabelCasinoProvider`). Owner decision 2026-12-02: QTech.
 * PGA (2026-12-05) follows the same rule: no whitelabel shows its games until enabled there.
 *
 * Everything that reads `whitelabel_casino_provider_settings` treats a missing row as ENABLED
 * (player list, launch, admin lists), so "off" has to be a stored row with enabled = false:
 * - existing whitelabels get it from `seed:qtech-casino` (switchOffProviderForTenantsWithoutSetting),
 * - a whitelabel created later gets it inside its creation transaction (seedDefaultOffCasinoProviders),
 * - a provider row created later from the admin gets it in createCasinoProviderDb.
 * A row that already exists is never touched, so an admin's choice survives every re-run.
 */
export const DEFAULT_OFF_CASINO_PROVIDER_KEYS: readonly string[] = [QTECH_PROVIDER_KEY, PGA_PROVIDER_KEY]

export function isDefaultOffCasinoProvider(key: string | null | undefined): boolean {
  if (!key) return false
  return DEFAULT_OFF_CASINO_PROVIDER_KEYS.includes(key.trim().toLowerCase())
}

export type ProviderSettingRow = { tenantId: string; providerId: number; enabled: false }

/** A new whitelabel: one enabled=false row for each default-off provider that exists. */
export function defaultOffProviderRows(tenantId: string, providers: Array<{ id: number; key: string }>): ProviderSettingRow[] {
  return providers
    .filter((p) => isDefaultOffCasinoProvider(p.key))
    .map((p) => ({ tenantId, providerId: p.id, enabled: false as const }))
}

/** Existing whitelabels: the tenants that have no setting row at all for the provider (a row of either value is kept). */
export function tenantsMissingProviderSetting(tenantIds: string[], tenantsWithRow: Iterable<string>): string[] {
  const has = new Set(tenantsWithRow)
  return [...new Set(tenantIds)].filter((id) => !has.has(id))
}

type Database = Pick<NodePgDatabase<any>, 'select' | 'insert'>

/** Run inside the whitelabel creation transaction. Returns the number of rows inserted. */
export async function seedDefaultOffCasinoProviders(database: Database, tenantId: string): Promise<number> {
  const providers = await database
    .select({ id: casinoApiProviders.id, key: casinoApiProviders.key })
    .from(casinoApiProviders)
    .where(inArray(casinoApiProviders.key, [...DEFAULT_OFF_CASINO_PROVIDER_KEYS]))
  const rows = defaultOffProviderRows(tenantId, providers)
  if (rows.length === 0) return 0
  const inserted = await database
    .insert(whitelabelCasinoProviderSettings)
    .values(rows)
    .onConflictDoNothing({ target: [whitelabelCasinoProviderSettings.tenantId, whitelabelCasinoProviderSettings.providerId] })
    .returning({ id: whitelabelCasinoProviderSettings.id })
  return inserted.length
}

/** Gives every whitelabel without a setting row for `providerId` an enabled=false row. Returns those tenant ids. */
export async function switchOffProviderForTenantsWithoutSetting(database: Database, providerId: number): Promise<string[]> {
  const tenants = await database.select({ id: whitelabels.id }).from(whitelabels)
  const existing = await database
    .select({ tenantId: whitelabelCasinoProviderSettings.tenantId })
    .from(whitelabelCasinoProviderSettings)
    .where(eq(whitelabelCasinoProviderSettings.providerId, providerId))
  const missing = tenantsMissingProviderSetting(tenants.map((t) => t.id), existing.map((r) => r.tenantId))
  if (missing.length === 0) return []
  const inserted = await database
    .insert(whitelabelCasinoProviderSettings)
    .values(missing.map((tenantId) => ({ tenantId, providerId, enabled: false })))
    .onConflictDoNothing({ target: [whitelabelCasinoProviderSettings.tenantId, whitelabelCasinoProviderSettings.providerId] })
    .returning({ tenantId: whitelabelCasinoProviderSettings.tenantId })
  return inserted.map((r) => r.tenantId)
}
