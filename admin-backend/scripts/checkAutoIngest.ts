/**
 * Read-only check for sports auto ingestion (Sports Builder → Auto).
 *
 *   npm run check:auto-ingest
 *
 * Shows the saved auto configs and when each runs next, then does one dry run per config with the worker's own
 * code: the feed is read for real, nothing is written. With no saved config it dry-runs Cricket, Football and
 * Tennis with every league, which is what the owner set up (2026-12-15).
 */
import 'dotenv/config'
import { inArray } from 'drizzle-orm'
import { sportsTable } from '@shared/db/schema.js'
import { db, pool } from '../src/db/client.js'
import { listActiveAutoConfigs } from '../src/repos/sports/sportsAutoConfigRepo.js'
import { autoIngestWindowDays, isAutoConfigDue, nextAutoRunAt, runAutoIngestion } from '../src/services/sports/autoIngestion.js'
import { createAutoIngestionDeps } from '../src/services/sports/autoIngestionDeps.js'

const ist = (value: Date | null) => value ? value.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'now (never ran)'

async function main() {
  const now = Date.now()
  console.log('\n== 1. Config')
  console.log('Gateway (SPORTS_API_BASE_URL) :', process.env.SPORTS_API_BASE_URL || 'http://174.138.121.69 (default)')
  console.log('SPORTS_AUTO_INGEST_ENABLED   :', process.env.SPORTS_AUTO_INGEST_ENABLED === 'false' ? 'false (worker OFF)' : 'on')
  console.log('Window (IST)                 :', autoIngestWindowDays(now).join(' and '))

  const sports = await db.select({ id: sportsTable.id, name: sportsTable.name, code: sportsTable.sportCode }).from(sportsTable)
  const nameOf = (id: string) => sports.find((sport) => String(sport.id) === id)?.name ?? id

  console.log('\n== 2. Saved auto configs (active)')
  const configs = await listActiveAutoConfigs()
  for (const config of configs) {
    const leagues = Array.isArray(config.leagueCodes) && config.leagueCodes.length ? `${config.leagueCodes.length} leagues` : 'All leagues'
    console.log(`${nameOf(String(config.sportId)).padEnd(14)} ${leagues.padEnd(12)} every ${config.frequencyHours}h  last ${config.lastRunStatus ?? 'never'}  next ${ist(nextAutoRunAt(config))}${isAutoConfigDue(config, now) ? '  (due)' : ''}`)
  }
  if (configs.length === 0) console.log('none: turn on Cricket, Football and Tennis in Sports Builder → Auto')

  console.log('\n== 3. Dry run (feed read for real, nothing written)')
  const targets = configs.length
    ? configs.map((config) => ({ sportId: String(config.sportId), leagueCodes: Array.isArray(config.leagueCodes) ? (config.leagueCodes as unknown[]).map(String) : [] }))
    : (await db.select({ id: sportsTable.id }).from(sportsTable).where(inArray(sportsTable.sportCode, ['4', '1', '2']))).map((sport) => ({ sportId: String(sport.id), leagueCodes: [] as string[] }))
  const real = createAutoIngestionDeps()
  for (const target of targets) {
    let next = 0
    const result = await runAutoIngestion({
      ...real,
      upsertLeague: async () => `dry-league-${++next}`,
      upsertEvent: async () => `dry-event-${++next}`,
      upsertMarket: async () => `dry-market-${++next}`,
      upsertRunner: async () => undefined,
      startRun: async () => 'dry-run',
      finishRun: async () => undefined,
    }, { whitelabelId: 'dry-run', sportId: target.sportId, leagueCodes: target.leagueCodes })
    console.log(`${nameOf(target.sportId).padEnd(14)} ${result.success ? 'OK  ' : 'FAIL'} ${result.message}`)
  }
}

main()
  .catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1 })
  .finally(() => pool.end())
