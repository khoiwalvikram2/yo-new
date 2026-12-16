import type { PoolClient } from 'pg'
import { pool } from '@src/db/client.js'
import { listActiveAutoConfigs } from '@src/repos/sports/sportsAutoConfigRepo.js'
import { isAutoConfigDue, runAutoIngestion } from './autoIngestion.js'
import { createAutoIngestionDeps } from './autoIngestionDeps.js'

/**
 * Runs the saved Sports Builder → Auto configs when they are due (last run + frequency; a failed run is retried after
 * 15 minutes). Each run adds the matches that start today or tomorrow in IST (see autoIngestion.ts).
 * Replaces the pg-boss chain (autoSportsQueue) on 2026-12-15: that chain queued its next run from inside the running
 * job, and pg-boss's singleton index (state < completed) dropped that job, so the schedule stopped after one run.
 * One instance at a time (advisory lock). Disable with SPORTS_AUTO_INGEST_ENABLED=false.
 */
const WORKER_LOCK = 'sports_auto_ingest:worker'
const INTERVAL_MS = 5 * 60_000

let timer: ReturnType<typeof setInterval> | null = null
let running = false
let stopped = true
let log: (data: unknown, message: string) => void = (data, message) => console.info(message, data)

async function tick() {
  if (running || stopped) return
  running = true
  let client: PoolClient | undefined
  let locked = false
  let broken = false
  const connectionError = () => { broken = true }
  try {
    client = await pool.connect()
    client.on('error', connectionError)
    const result = await client.query('select pg_try_advisory_lock(hashtext($1::text)) as locked', [WORKER_LOCK])
    locked = result.rows[0]?.locked === true
    if (!locked || stopped) return
    const configs = await listActiveAutoConfigs()
    for (const config of configs) {
      if (stopped || broken) break
      if (!isAutoConfigDue(config, Date.now())) continue
      const leagueCodes = Array.isArray(config.leagueCodes) ? (config.leagueCodes as unknown[]).map(String) : []
      const outcome = await runAutoIngestion(createAutoIngestionDeps(), {
        whitelabelId: String(config.whitelabelId),
        sportId: String(config.sportId),
        leagueCodes,
      })
      log({
        sportId: config.sportId,
        success: outcome.success,
        events: outcome.eventsUpserted,
        markets: outcome.marketsUpserted,
        skipped: outcome.skippedEventsCount,
        otherDays: outcome.outsideWindowCount,
      }, outcome.success ? 'Sports auto-ingest run' : `Sports auto-ingest run failed: ${outcome.message}`)
    }
  } catch (error) {
    if (!stopped) log({ error: error instanceof Error ? error.message.slice(0, 300) : 'failed' }, 'Sports auto-ingest worker failed')
  } finally {
    if (client) {
      try { if (locked && !broken) await client.query('select pg_advisory_unlock(hashtext($1::text))', [WORKER_LOCK]) }
      catch { broken = true }
      finally {
        client.removeListener('error', connectionError)
        // Destroying a broken connection also drops its session lock.
        client.release(broken)
      }
    }
    running = false
  }
}

export function startSportsAutoIngestWorker(logger?: typeof log) {
  if (timer || process.env.SPORTS_AUTO_INGEST_ENABLED === 'false') return
  if (logger) log = logger
  stopped = false
  timer = setInterval(() => { void tick() }, INTERVAL_MS)
  timer.unref()
  void tick()
}

export function stopSportsAutoIngestWorker() {
  stopped = true
  if (timer) clearInterval(timer)
  timer = null
}
