import PgBoss from 'pg-boss'
import { getSSLConfig } from '@shared/db/ssl.js'
import { runReferralWeeklyLosing } from './weeklyLosingService.js'

/**
 * Runs the Weekly Losing referral job (weeklyLosingService.ts) every day at 01:00 IST, after the commission accrual
 * (00:30). Daily rather than Monday only: a week whose bets are still open waits and is paid on a later day, and a
 * day the server was down is caught up the next. Paying is idempotent per rule, referee and week, so extra runs are
 * no-ops. pg-boss cron (`boss.schedule`), as losingBonusScheduler and commissionScheduler do: the schedule row is
 * upserted by name, and the timekeeper makes one job per tick across instances.
 */
export const REFERRAL_WEEKLY_LOSING_JOB = 'referral/weekly-losing'
const CRON_DAILY_01_00 = '0 1 * * *'
const TZ_IST = 'Asia/Kolkata'

let boss: PgBoss | null = null
let ownBoss = false

export async function startReferralWeeklyLosingScheduler(): Promise<void> {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) return

  try {
    const { getSnapshotQueue } = await import('@src/services/snapshotQueue.js')
    const existingBoss = getSnapshotQueue()
    if (existingBoss) {
      boss = existingBoss
      ownBoss = false
    } else {
      const ssl = getSSLConfig(connectionString)
      boss = new PgBoss({ connectionString, ssl: ssl === false ? undefined : ssl })
      // pg-boss re-emits pool errors; without a listener a dropped DB connection crashes the whole server
      boss.on('error', (err) => console.error('[referral-weekly-losing] pg-boss error:', err.message))
      await boss.start()
      ownBoss = true
    }

    await boss.schedule(REFERRAL_WEEKLY_LOSING_JOB, CRON_DAILY_01_00, {}, { tz: TZ_IST })
    await boss.work(REFERRAL_WEEKLY_LOSING_JOB, async () => {
      const stats = await runReferralWeeklyLosing()
      console.info(
        `[referral-weekly-losing] programs ${stats.programs}, paid ${stats.paid}, waiting ${stats.deferred}, credit skipped ${stats.creditSkipped}, errors ${stats.errors}`
      )
    })
  } catch (err) {
    console.error('[referral-weekly-losing] start failed:', err instanceof Error ? err.message : String(err))
  }
}

export function stopReferralWeeklyLosingScheduler(): void {
  if (boss && ownBoss) {
    boss.stop().catch((err) => {
      console.error('[referral-weekly-losing] stop failed:', err instanceof Error ? err.message : String(err))
    })
  }
  boss = null
  ownBoss = false
}
