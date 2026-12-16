/**
 * Bonus cards that reach their expiry are expired (shared/src/services/bonusExpiry.ts) every 15 minutes, across all
 * tenants, by a pg-boss cron schedule in IST. pg-boss `publish()` creates no job in this codebase, so the job must
 * be registered with `boss.schedule` and a worker for the same name; the worker never enqueues the next run itself,
 * and a failing run is logged and swallowed (the next tick runs again). The scheduler is started by the app entry
 * below the SERVER_ROLE=crm early return, like the other schedulers, and stopped on shutdown.
 *
 * No database: the boss is a fake that records calls.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/services/__tests__/bonusExpiryScheduler.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BONUS_EXPIRY_JOB, registerBonusExpiryJob } from '../bonusExpiryScheduler.js'

function fakeBoss() {
  const calls: Array<{ method: string; args: unknown[] }> = []
  let handler: ((...a: unknown[]) => Promise<unknown>) | null = null
  const boss = {
    schedule: async (...args: unknown[]) => {
      calls.push({ method: 'schedule', args })
    },
    work: async (name: string, fn: (...a: unknown[]) => Promise<unknown>) => {
      calls.push({ method: 'work', args: [name] })
      handler = fn
      return 'worker-id'
    },
    send: async (...args: unknown[]) => {
      calls.push({ method: 'send', args })
      return null
    },
    publish: async (...args: unknown[]) => {
      calls.push({ method: 'publish', args })
      return []
    },
  }
  return { boss, calls, run: () => handler!({ id: 'job-1', name: BONUS_EXPIRY_JOB, data: {} }) }
}

const empty = { pendingExpired: [], activeExpired: [], zeroWageringReleased: [], failed: 0 }

describe('bonus expiry scheduling', () => {
  it('registers an every-15-minutes cron in Asia/Kolkata and a worker for the same job', async () => {
    const { boss, calls } = fakeBoss()
    await registerBonusExpiryJob(boss as any, async () => empty)
    const schedule = calls.find((c) => c.method === 'schedule')
    assert.ok(schedule, 'boss.schedule must be called')
    const [name, cron, data, opts] = schedule!.args as [string, string, object, { tz?: string }]
    assert.equal(name, BONUS_EXPIRY_JOB)
    assert.equal(name, 'bonus/expire-overdue')
    assert.equal(cron, process.env.BONUS_EXPIRY_CRON || '*/15 * * * *')
    assert.deepEqual(data, {})
    assert.equal(opts?.tz, 'Asia/Kolkata')
    assert.deepEqual(calls.find((c) => c.method === 'work')?.args, [BONUS_EXPIRY_JOB])
    assert.equal(calls.filter((c) => c.method === 'send' || c.method === 'publish').length, 0)
  })

  it('the worker runs the expiry each tick and does not send or publish the next run', async () => {
    const { boss, calls, run } = fakeBoss()
    let runs = 0
    await registerBonusExpiryJob(boss as any, async () => {
      runs++
      return empty
    })
    await run()
    await run()
    assert.equal(runs, 2)
    assert.equal(calls.filter((c) => c.method === 'send' || c.method === 'publish').length, 0)
  })

  it('a failing run is logged and swallowed', async () => {
    const { boss, run } = fakeBoss()
    const originalError = console.error
    const logged: unknown[][] = []
    console.error = (...a: unknown[]) => {
      logged.push(a)
    }
    try {
      await registerBonusExpiryJob(boss as any, async () => {
        throw new Error('boom')
      })
      await assert.doesNotReject(run())
      assert.ok(logged.some((a) => a.map(String).join(' ').includes('boom')))
    } finally {
      console.error = originalError
    }
  })

  it('the app entry starts it below the SERVER_ROLE=crm return and stops it on SIGINT and SIGTERM', () => {
    const entry = readFileSync(new URL('../../index.ts', import.meta.url), 'utf8')
    assert.match(entry, /import \{ startBonusExpiryScheduler \} from '@src\/services\/bonusExpiryScheduler\.js'/)
    const crmReturn = entry.indexOf("env.SERVER_ROLE === 'crm'")
    const start = entry.indexOf('await startBonusExpiryScheduler()')
    assert.ok(crmReturn > 0 && start > crmReturn, 'started after the CRM-only early return, so scheduled work has one owner')
    assert.equal(entry.split('stopBonusExpiryScheduler()').length - 1, 2, 'stopped in both shutdown handlers')
  })
})
