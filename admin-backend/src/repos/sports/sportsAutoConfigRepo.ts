import { db } from '@/db/client.js'
import { sportsAutoConfigsTable, sportsLeaguesTable } from '@shared/db/schema.js'
import { and, eq, inArray } from 'drizzle-orm'

export type SportsAutoConfig = typeof sportsAutoConfigsTable.$inferSelect

export async function markAutoConfigRunning(whitelabelId: string, sportId: string) {
  await db
    .update(sportsAutoConfigsTable)
    .set({ lastRunStatus: 'running', updatedAt: new Date() })
    .where(and(eq(sportsAutoConfigsTable.whitelabelId, whitelabelId), eq(sportsAutoConfigsTable.sportId, sportId)))
}

export async function markAutoConfigSuccess(whitelabelId: string, sportId: string) {
  await db
    .update(sportsAutoConfigsTable)
    .set({ lastRunAt: new Date(), lastRunStatus: 'success', updatedAt: new Date() })
    .where(and(eq(sportsAutoConfigsTable.whitelabelId, whitelabelId), eq(sportsAutoConfigsTable.sportId, sportId)))
}

export async function markAutoConfigFailure(whitelabelId: string, sportId: string) {
  await db
    .update(sportsAutoConfigsTable)
    .set({ lastRunAt: new Date(), lastRunStatus: 'failure', updatedAt: new Date() })
    .where(and(eq(sportsAutoConfigsTable.whitelabelId, whitelabelId), eq(sportsAutoConfigsTable.sportId, sportId)))
}

export async function getAutoConfig(whitelabelId: string, sportId: string): Promise<SportsAutoConfig | null> {
  const rows = await db
    .select()
    .from(sportsAutoConfigsTable)
    .where(and(eq(sportsAutoConfigsTable.whitelabelId, whitelabelId), eq(sportsAutoConfigsTable.sportId, sportId)))
  return rows[0] ?? null
}

export async function listActiveAutoConfigs(): Promise<SportsAutoConfig[]> {
  return db
    .select()
    .from(sportsAutoConfigsTable)
    .where(eq(sportsAutoConfigsTable.active, true))
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A config's saved leagues as provider league codes, the ones the sports feed knows. Before 2026-12-15 the Auto tab
 * listed the platform's own leagues and saved their DB id (sports_leagues.id); the feed answers [] for that, so a run
 * added nothing. Such an id becomes its league_code; anything else is kept as it is. Order kept, duplicates dropped.
 */
export async function providerLeagueCodes(values: unknown[] | null | undefined, exec: any = db): Promise<string[]> {
  const list = [...new Set((values ?? []).map((value) => String(value ?? '').trim()).filter(Boolean))]
  const ids = list.filter((value) => UUID.test(value))
  const codeById = new Map<string, string>()
  if (ids.length) {
    const rows = await exec.select({ id: sportsLeaguesTable.id, code: sportsLeaguesTable.leagueCode })
      .from(sportsLeaguesTable)
      .where(inArray(sportsLeaguesTable.id, ids))
    for (const row of rows) codeById.set(String(row.id).toLowerCase(), String(row.code))
  }
  return [...new Set(list.map((value) => codeById.get(value.toLowerCase()) ?? value))]
}
