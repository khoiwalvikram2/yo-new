/**
 * Read-only health check for the sports event auto-close worker.
 *
 *   npm run check:event-auto-close
 *
 * Runs one dry cycle with the worker's own code (nothing is closed; at most 2 provider lookups go through the
 * gateway), then shows what the worker closed recently and whether any open bet sits on an inactive event.
 */
import 'dotenv/config'
import { inArray, sql } from 'drizzle-orm'
import { sportsEventsTable } from '@shared/db/schema.js'
import { db, pool } from '../src/db/client.js'
import { listEventAutoCloseCandidates } from '../src/repos/sports/sportsEventAutoCloseRepo.js'
import { EventAutoCloseMemory, runEventAutoCloseCycle, type EventCloseDecision } from '../src/services/sports/sportsEventAutoClose.js'
import { createEventAutoCloseGateway, sportsFeedBaseUrl } from '../src/services/sports/sportsEventAutoCloseGateway.js'

const ist = (value: unknown) => value ? new Date(value as string).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''
const short = (text: unknown, max = 40) => String(text ?? '').slice(0, max)
const describe = (decision: EventCloseDecision) => decision.state === 'finished' ? `FINISHED (${decision.reason})` : decision.state.toUpperCase()

async function main() {
  console.log('\n== 1. Config')
  console.log('Gateway (SPORTS_API_BASE_URL) :', sportsFeedBaseUrl())
  console.log('SPORTS_EVENT_AUTO_CLOSE_ENABLED:', process.env.SPORTS_EVENT_AUTO_CLOSE_ENABLED === 'false' ? 'false (worker OFF)' : 'on')

  const gateway = createEventAutoCloseGateway(new AbortController().signal)
  console.log('\n== 2. Gateway')
  console.log('feed healthy (socket connected):', await gateway.feedHealthy() ? 'YES' : 'NO')

  console.log('\n== 3. Dry run (nothing is closed)')
  const rows: Array<{ candidateId: string; decision: EventCloseDecision; listed: boolean | null; snapshot: string; providerStatus: string | null | undefined; start: Date }> = []
  const stats = await runEventAutoCloseCycle({
    ...gateway,
    listCandidates: () => listEventAutoCloseCandidates(),
    pause: () => new Promise((resolve) => setTimeout(resolve, 2_000)),
    close: async () => false,
    now: Date.now,
    stopped: () => false,
    onDecision: (candidate, decision, signals) => rows.push({
      candidateId: candidate.eventId, decision, listed: signals.listedByProvider, snapshot: signals.snapshot,
      providerStatus: signals.providerStatus, start: candidate.startTime,
    }),
  }, new EventAutoCloseMemory())
  const ids = rows.map((row) => row.candidateId)
  const names = new Map<string, string>()
  if (ids.length) {
    for (const event of await db.select({ id: sportsEventsTable.id, name: sportsEventsTable.name }).from(sportsEventsTable).where(inArray(sportsEventsTable.id, ids))) {
      names.set(String(event.id), String(event.name))
    }
  }
  const counts = rows.reduce<Record<string, number>>((all, row) => ({ ...all, [describe(row.decision)]: (all[describe(row.decision)] ?? 0) + 1 }), {})
  console.log('candidates (active, started, no open bets):', stats.candidates)
  console.log('decisions:', counts)
  if (stats.errors.length) console.log('errors:', stats.errors)
  console.table(rows.slice(0, 40).map((row) => ({
    event: short(names.get(row.candidateId)), start_IST: ist(row.start),
    inProviderList: row.listed === null ? '?' : row.listed ? 'yes' : 'no',
    matchOdds: row.snapshot, providerStatus: row.providerStatus ?? '', decision: describe(row.decision),
  })))
  if (rows.length > 40) console.log(`... ${rows.length - 40} more`)
  console.log('FINISHED rows are closed by the worker after 3 checks over 5+ minutes (about 6-8 minutes).')

  console.log('\n== 4. Closed by the worker (last 24 hours)')
  const closed = await db.execute(sql`
    select a.created_at, e.name, a.after->>'reason' as reason, a.after->>'matchOddsSnapshot' as snapshot,
      a.after->>'providerStatus' as provider_status
    from audit_logs a left join sports_events e on e.id::text = a.resource_id
    where a.action = 'autoCloseEvent' and a.created_at > now() - interval '24 hours'
    order by a.created_at desc`)
  console.log('closed in last 24h:', closed.rows.length)
  console.table(closed.rows.slice(0, 15).map((row: any) => ({
    closed_IST: ist(row.created_at), event: short(row.name), reason: row.reason, matchOdds: row.snapshot, providerStatus: row.provider_status ?? '',
  })))
  const reopened = await db.execute(sql`
    select count(*)::int as n from audit_logs
    where action = 'reopenEventWithOpenBets' and created_at > now() - interval '24 hours'`)
  console.log('reopened after a result rollback (last 24h):', (reopened.rows[0] as any)?.n ?? 0)

  console.log('\n== 5. Safety: open bets on inactive events (should be 0)')
  const stuck = await db.execute(sql`
    select e.name, e.status, count(*)::int as open_bets,
      (select a.actor_id from audit_logs a where a.resource_id = e.id::text
        and a.action in ('autoCloseEvent', 'setEventStatus') order by a.created_at desc limit 1) as last_closed_by
    from sports_bets b join sports_events e on e.id = b.event_id
    where b.status in ('matched', 'unmatched') and e.status <> 'active'
    group by e.id, e.name, e.status order by open_bets desc limit 20`)
  console.log('events:', stuck.rows.length)
  if (stuck.rows.length) console.table(stuck.rows.map((row: any) => ({ event: short(row.name), open_bets: row.open_bets, last_closed_by: row.last_closed_by ?? '' })))
}

main()
  .catch((error) => { console.error('Check failed:', error instanceof Error ? error.message : error); process.exitCode = 1 })
  .finally(() => pool.end())
