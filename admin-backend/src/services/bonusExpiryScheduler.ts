/**
 * Expires bonus cards that reached their expiry, every 15 minutes, across all tenants
 * (shared/src/services/bonusExpiry.ts): a pending card past its expiry becomes 'expired'; an active card whose
 * wagering was not done by its expiry becomes 'expired' and the bonus money left in the bonus wallet is removed; an
 * active Roll Over card stuck at Wagering 0 is completed and released (bonusZeroWagering.ts).
 * The player's bonusData query and activate / switch mutations (user-backend) run the same expiry lazily for the
 * one player, so this run only has to catch the players who are not looking.
 *
 * Modelled on casinoStuckRoundScheduler.ts: the pg-boss cron API (`boss.schedule`, IST) with a worker for the same
 * name, never `publish()`, which creates no job in this codebase. Cron dedupes across instances, so N pods still
 * produce one run, and the expiry itself is safe to run concurrently. Verify it by finding `bonus/expire-overdue`
 * in `pgboss.job`.
 *
 * Tuning:
 *   BONUS_EXPIRY_CRON   cron expression (default every 15 minutes)
 */

import PgBoss from 'pg-boss'
import { getSSLConfig } from '@shared/db/ssl.js'
import { expireOverdueBonusAwards, type ExpireOverdueBonusAwardsResult } from '@shared/services/bonusExpiry.js'
import { db } from '@src/db/client.js'

export const BONUS_EXPIRY_JOB = 'bonus/expire-overdue'
const CRON_EVERY_15_MIN = process.env.BONUS_EXPIRY_CRON || '*/15 * * * *'
const TZ_IST = 'Asia/Kolkata'

type BossLike = Pick<PgBoss, 'schedule' | 'work'>

let boss: PgBoss | null = null
let ownBoss = false // true only when we created our own PgBoss (do not stop the shared instance)

/** One run across every tenant. */
function expireAcrossAllTenants(): Promise<ExpireOverdueBonusAwardsResult> {
  return expireOverdueBonusAwards({ tx: db })
}

/** Registers the cron schedule and its worker. Exported for the registration test (fake boss, no database). */
export async function registerBonusExpiryJob(
  target: BossLike,
  run: () => Promise<ExpireOverdueBonusAwardsResult> = expireAcrossAllTenants,
): Promise<void> {
  await target.schedule(BONUS_EXPIRY_JOB, CRON_EVERY_15_MIN, {}, { tz: TZ_IST })
  await target.work(BONUS_EXPIRY_JOB, async () => {
    try {
      const result = await run()
      const released = result.zeroWageringReleased?.length ?? 0
      if (result.pendingExpired.length > 0 || result.activeExpired.length > 0 || released > 0 || result.failed > 0) {
        const removed = result.activeExpired.reduce((s, r) => s + r.bonusRemoved, 0)
        console.log(
          `[bonus-expiry] expired ${result.pendingExpired.length} pending and ${result.activeExpired.length} active ` +
            `card(s), bonus removed ${removed.toFixed(2)}, released ${released} wagering-0 card(s), failed ${result.failed}`,
        )
      }
    } catch (err) {
      // Swallowed so pg-boss does not retry a run that simply runs again on the next tick.
      console.error('[bonus-expiry] run failed:', err instanceof Error ? err.message : String(err))
    }
  })
}

export async function startBonusExpiryScheduler(): Promise<void> {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    return
  }

  try {
    const { getSnapshotQueue } = await import('@src/services/snapshotQueue.js')
    const existingBoss = getSnapshotQueue()

    if (existingBoss) {
      boss = existingBoss
      ownBoss = false
    } else {
      const ssl = getSSLConfig(connectionString)
      boss = new PgBoss({
        connectionString,
        ssl: ssl === false ? undefined : ssl,
      })
      // pg-boss re-emits pool errors; without a listener a dropped DB connection crashes the whole server
      boss.on('error', (err) => console.error('[bonus-expiry] pg-boss error:', err.message))
      await boss.start()
      ownBoss = true
    }

    await registerBonusExpiryJob(boss)
  } catch (err) {
    console.error('[bonus-expiry] startBonusExpiryScheduler failed:', err instanceof Error ? err.message : String(err))
  }
}

export function stopBonusExpiryScheduler(): void {
  if (boss && ownBoss) {
    boss.stop().catch((err) => {
      console.error('[bonus-expiry] stop failed:', err instanceof Error ? err.message : String(err))
    })
  }
  boss = null
  ownBoss = false
}
