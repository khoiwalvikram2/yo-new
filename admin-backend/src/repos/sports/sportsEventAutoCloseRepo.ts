/**
 * Reads and writes of the sports event auto-close worker (ported by intent from the gw platform, 2026-12-15).
 * Events are global (no tenant), so the audit rows go to tenant 'default'. Every function takes `exec` so a test
 * can run it on its own pool.
 */
import { and, eq, exists, inArray, sql } from 'drizzle-orm'
import {
  auditLogs, sportsBets, sportsEventsTable, sportsLeaguesTable, sportsMarketsTable, sportsTable,
} from '@shared/db/schema.js'
import { db } from '@src/db/client.js'

/** Bets that still need a result; an event with any of these is never closed automatically. */
const OPEN_BET_STATUSES = ['matched', 'unmatched'] as const
const MAX_MATCH_ODDS_CODES = 5

export const EVENT_AUTO_CLOSE_ACTOR = 'auto:event-close'

export interface EventAutoCloseCandidate {
  eventId: string
  /** Provider event id */
  eventCode: string
  /** Provider league (tournament) id */
  leagueCode: string
  /** Provider sport id */
  sportCode: string
  startTime: Date
  /** Provider codes of the event's Match Odds markets, active and newest first (a re-import can add one) */
  matchOddsCodes: string[]
}

const openBetsOf = (exec: any, eventId: any) => exec.select({ one: sql`1` }).from(sportsBets).where(and(
  eq(sportsBets.eventId, eventId),
  inArray(sportsBets.status, [...OPEN_BET_STATUSES]),
))

/**
 * Active events that have started and have no open bets on any market, most recent first (so a match that just
 * ended is checked even when old leftovers fill the limit).
 * start_time is stored as UTC wall time (timestamp without time zone), so it is compared and read as UTC.
 */
export async function listEventAutoCloseCandidates(limit = 500, exec: any = db): Promise<EventAutoCloseCandidate[]> {
  const result = await exec.execute(sql`
    select e.id, e.event_code, l.league_code, s.sport_code,
      (extract(epoch from (e.start_time at time zone 'utc')) * 1000)::bigint as start_ms,
      array(
        select m.market_code from ${sportsMarketsTable} as m
        where m.event_id = e.id
          and lower(m.type) in ('match_odds', 'match-odds', 'exchange')
          and lower(regexp_replace(btrim(m.name), '[[:space:]]+', ' ', 'g')) = 'match odds'
        order by (m.status = 'active') desc, m.created_at desc, m.id
        limit ${MAX_MATCH_ODDS_CODES}
      ) as match_odds_codes
    from ${sportsEventsTable} as e
    join ${sportsLeaguesTable} as l on l.id = e.league_id
    join ${sportsTable} as s on s.id = l.sport_id
    where e.status = 'active'
      and e.start_time <= timezone('utc', now())
      and not exists (
        select 1 from ${sportsBets} as b
        where b.event_id = e.id and b.status in (${sql.join(OPEN_BET_STATUSES.map((status) => sql`${status}`), sql`, `)})
      )
    order by e.start_time desc, e.id
    limit ${limit}
  `)
  return result.rows.map((row: any) => ({
    eventId: String(row.id),
    eventCode: String(row.event_code ?? '').trim(),
    leagueCode: String(row.league_code ?? '').trim(),
    sportCode: String(row.sport_code ?? '').trim(),
    startTime: new Date(Number(row.start_ms)),
    matchOddsCodes: (Array.isArray(row.match_odds_codes) ? row.match_odds_codes : [])
      .map((code: unknown) => String(code ?? '').trim()).filter(Boolean),
  }))
}

/**
 * Set a finished event inactive and audit why, unless it gained an open bet. Bet placement holds FOR SHARE on the
 * event row until it commits, so locking the row first waits for in-flight bets, and the open-bet check (a new
 * statement) then sees them; a bet that starts later reads the event as inactive and is rejected.
 */
export async function closeFinishedEvent(eventId: string, evidence: Record<string, unknown>, exec: any = db): Promise<boolean> {
  return exec.transaction(async (tx: any) => {
    const [event] = await tx.select({ id: sportsEventsTable.id }).from(sportsEventsTable)
      .where(and(eq(sportsEventsTable.id, eventId), eq(sportsEventsTable.status, 'active')))
      .for('update')
    if (!event) return false
    const [openBet] = await openBetsOf(tx, eventId).limit(1)
    if (openBet) return false
    await tx.update(sportsEventsTable)
      .set({ status: 'inactive', updatedAt: new Date() })
      .where(eq(sportsEventsTable.id, eventId))
    await tx.insert(auditLogs).values({
      tenant: 'default', actorId: EVENT_AUTO_CLOSE_ACTOR, domain: 'sports', action: 'autoCloseEvent',
      resourceType: 'event', resourceId: eventId,
      before: { status: 'active' }, after: { status: 'inactive', ...evidence },
    })
    return true
  })
}

/**
 * A result rollback reopened bets: an event closed after it finished must be active again, or those bets can be
 * neither declared nor settled automatically. Returns true when the event was reactivated.
 */
export async function reopenEventWithOpenBets(eventId: string, actorId: string, exec: any = db): Promise<boolean> {
  return exec.transaction(async (tx: any) => {
    const reopened = await tx.update(sportsEventsTable)
      .set({ status: 'active', updatedAt: new Date() })
      .where(and(
        eq(sportsEventsTable.id, eventId),
        eq(sportsEventsTable.status, 'inactive'),
        exists(openBetsOf(tx, sportsEventsTable.id)),
      ))
      .returning({ id: sportsEventsTable.id })
    if (!reopened.length) return false
    await tx.insert(auditLogs).values({
      tenant: 'default', actorId, domain: 'sports', action: 'reopenEventWithOpenBets',
      resourceType: 'event', resourceId: eventId,
      before: { status: 'inactive' }, after: { status: 'active', reason: 'result_rollback' },
    })
    return true
  })
}
