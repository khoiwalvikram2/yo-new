import type { PoolClient } from 'pg'
import { pool } from '@src/db/client.js'
import { closeFinishedEvent, listEventAutoCloseCandidates } from '@src/repos/sports/sportsEventAutoCloseRepo.js'
import { EventAutoCloseMemory, runEventAutoCloseCycle } from './sportsEventAutoClose.js'
import { createEventAutoCloseGateway } from './sportsEventAutoCloseGateway.js'

/**
 * Sets finished events inactive so the user apps stop listing them. Only provider end signals count, never age:
 * the provider closed the event's Match Odds market, or dropped the event from its list and has no Match Odds data
 * for it while its feed is healthy. The event must also have no open bets, for at least 5 minutes and 3 checks.
 * Reads the gateway's cached event list and socket snapshots; provider REST lookups are rationed (see
 * PROVIDER_STATUS_CHECKS_PER_CYCLE) because they share one rate gate with bet validation.
 * Disable with SPORTS_EVENT_AUTO_CLOSE_ENABLED=false. Dry run: npm run check:event-auto-close.
 * Ported by intent from the gw platform (2026-12-15); the player sites list only active events.
 */
const WORKER_LOCK = 'sports_event_auto_close:worker'
const INTERVAL_MS = 2 * 60_000
const PROVIDER_CHECK_PAUSE_MS = 2_000

const memory = new EventAutoCloseMemory()
let timer: ReturnType<typeof setInterval> | null = null
let running = false
let stopped = true
let stopController = new AbortController()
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
    const stats = await runEventAutoCloseCycle({
      ...createEventAutoCloseGateway(stopController.signal),
      listCandidates: () => listEventAutoCloseCandidates(),
      pause: () => new Promise((resolve) => setTimeout(resolve, PROVIDER_CHECK_PAUSE_MS)),
      close: (candidate, reason, evidence) => closeFinishedEvent(candidate.eventId, {
        reason,
        eventCode: candidate.eventCode,
        matchOddsCodes: candidate.matchOddsCodes,
        matchOddsSnapshot: evidence.snapshot,
        providerStatus: evidence.providerStatus ?? null,
        startTime: candidate.startTime.toISOString(),
      }),
      now: Date.now,
      stopped: () => stopped || broken,
    }, memory)
    if (stats.closed || stats.errors.length) log(stats, 'Sports event auto-close cycle')
  } catch (error) {
    if (!stopped) log({ error: error instanceof Error ? error.message.slice(0, 300) : 'failed' }, 'Sports event auto-close worker failed')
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

export function startSportsEventAutoCloseWorker(logger?: typeof log) {
  if (timer || process.env.SPORTS_EVENT_AUTO_CLOSE_ENABLED === 'false') return
  if (logger) log = logger
  stopped = false
  stopController = new AbortController()
  timer = setInterval(() => { void tick() }, INTERVAL_MS)
  timer.unref()
  void tick()
}

export function stopSportsEventAutoCloseWorker() {
  stopped = true
  stopController.abort()
  if (timer) clearInterval(timer)
  timer = null
}
