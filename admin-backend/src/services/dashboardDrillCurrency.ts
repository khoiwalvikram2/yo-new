/**
 * "All whitelabels" drill-downs (director core mode) list every whitelabel's rows together. A row is one player's,
 * agent's, request's or bet's, so its money is in one whitelabel's base currency, the one that whitelabel's figures
 * are in. The row names that currency (DashboardDrillRow.currency) and the client shows the amount with that
 * currency's symbol, instead of converting it as if it were in the platform's currency. The whitelabel is the row's
 * player's, else its agent's; a row with neither, or whose whitelabel's currency cannot be read, names none rather
 * than a guessed one. The cards these lists open from are converted per whitelabel (dashboardCoreTotals); the lists
 * show a row count, never a money total, so there is no list total to convert.
 */
import { inArray } from 'drizzle-orm'
import { db } from '@/db/client.js'
import { agents, users } from '@shared/db/schema.js'
import { getWhitelabelBaseCurrency } from '@/services/dashboardService.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The reads behind rowCurrencies; the unit tests stand in for them. */
export interface DrillCurrencyDeps {
  /** The tenant of each player and agent asked for (agent ids are uuids). */
  tenantsOf: (playerIds: number[], agentIds: string[]) => Promise<{ players: Map<number, string>; agents: Map<string, string> }>
  currency: (tenant: string) => Promise<string>
}

export const drillCurrencyReaders: DrillCurrencyDeps = {
  tenantsOf: async (playerIds, agentIds) => {
    const [playerRows, agentRows] = await Promise.all([
      playerIds.length ? db.select({ id: users.id, tenant: users.tenant }).from(users).where(inArray(users.id, playerIds)) : [],
      agentIds.length ? db.select({ id: agents.id, tenant: agents.tenantId }).from(agents).where(inArray(agents.id, agentIds)) : [],
    ])
    return {
      players: new Map(playerRows.map((row) => [Number(row.id), String(row.tenant)])),
      agents: new Map(agentRows.map((row) => [String(row.id), String(row.tenant)])),
    }
  },
  currency: getWhitelabelBaseCurrency,
}

/** Each row's currency, in order: its player's whitelabel's, else its agent's, else null. */
export async function rowCurrencies(
  rows: ReadonlyArray<{ playerId: number | null; agentId: string | null }>,
  deps: DrillCurrencyDeps = drillCurrencyReaders,
): Promise<Array<string | null>> {
  if (rows.length === 0) return []
  const playerIds = [...new Set(rows.flatMap((row) => (row.playerId === null ? [] : [row.playerId])))]
  const agentIds = [...new Set(rows.flatMap((row) => (row.agentId && UUID.test(row.agentId) ? [row.agentId] : [])))]
  const { players, agents: agentTenants } = await deps.tenantsOf(playerIds, agentIds)
  const tenantOf = (row: { playerId: number | null; agentId: string | null }) =>
    (row.playerId !== null ? players.get(row.playerId) : undefined) ?? (row.agentId ? agentTenants.get(row.agentId) : undefined)
  const tenants = [...new Set(rows.map(tenantOf).filter((tenant): tenant is string => tenant !== undefined))]
  const currencies = new Map<string, string | null>(
    await Promise.all(tenants.map(async (tenant) => [tenant, await deps.currency(tenant).catch(() => null)] as const)),
  )
  return rows.map((row) => {
    const tenant = tenantOf(row)
    return tenant === undefined ? null : (currencies.get(tenant) ?? null)
  })
}
