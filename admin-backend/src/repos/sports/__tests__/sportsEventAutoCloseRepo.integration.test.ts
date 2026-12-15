/**
 * Event auto-close repo against PostgreSQL, in a schema this test creates and drops (ported from the gw platform).
 * The repo runs on this test's own pool (search_path = that schema), passed as `exec`: the app pool pins its own
 * session options, so a search_path in the URL would not reach it. Never runs against a remote database.
 */
import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as repo from '../sportsEventAutoCloseRepo.js'
import { pool as appPool } from '@src/db/client.js'

const databaseUrl = process.env.DATABASE_URL
const address = databaseUrl ? new URL(databaseUrl) : null
const local = Boolean(address && ['localhost', '127.0.0.1', '::1'].includes(address.hostname))
const schema = '__event_auto_close_test_' + randomUUID().replaceAll('-', '')
// A non-UTC session proves start_time (UTC wall time) is compared and read as UTC.
const sessionOptions = `-c search_path=${schema} -c TimeZone=Asia/Kolkata`
const sportId = randomUUID(), leagueId = randomUUID()
let control: pg.Pool | undefined
let pool: pg.Pool | undefined
let exec: any
let created = false

before(async () => {
  if (!local) return
  control = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 })
  await control.query(`create schema "${schema}"`)
  created = true
  await control.query(`
    create table "${schema}".sports (id uuid primary key, sport_code text);
    create table "${schema}".sports_leagues (id uuid primary key, sport_id uuid, league_code text);
    create table "${schema}".sports_events (
      id uuid primary key, league_id uuid, event_code text, start_time timestamp, status text,
      updated_at timestamp default now()
    );
    create table "${schema}".sports_markets (
      id uuid primary key, event_id uuid, market_code text, name text, type text, status text default 'active',
      created_at timestamp default now()
    );
    create table "${schema}".sports_bets (id uuid primary key, event_id uuid, status text);
    create table "${schema}".audit_logs (
      id serial primary key, tenant text default 'default', actor_id text, domain text, action text,
      resource_type text, resource_id text, before jsonb, after jsonb, created_at timestamptz default now()
    );
  `)
  pool = new pg.Pool({ connectionString: databaseUrl, options: sessionOptions })
  exec = drizzle(pool)
  assert.equal((await pool.query('show search_path')).rows[0].search_path, schema)
})

beforeEach(async () => {
  if (!local) return
  await pool!.query('truncate sports, sports_leagues, sports_events, sports_markets, sports_bets, audit_logs')
  await pool!.query(`insert into sports values ($1, '4')`, [sportId])
  await pool!.query(`insert into sports_leagues values ($1, $2, '12345')`, [leagueId, sportId])
})

after(async () => {
  if (pool) await pool.end()
  if (control) {
    try {
      if (created && /^__event_auto_close_test_[a-f0-9]{32}$/.test(schema)) await control.query(`drop schema "${schema}" cascade`)
    } finally { await control.end() }
  }
  await appPool.end().catch(() => {})
})

/** start: SQL expression for a UTC wall-time timestamp, as the app stores it. */
async function event(start: string, status = 'active') {
  const id = randomUUID()
  await pool!.query(`insert into sports_events (id, league_id, event_code, start_time, status) values ($1, $2, $3, ${start}, $4)`,
    [id, leagueId, `ev-${id.slice(0, 8)}`, status])
  return id
}
async function market(eventId: string, name: string, type: string, code: string, status = 'active', createdAt = 'now()') {
  await pool!.query(`insert into sports_markets (id, event_id, market_code, name, type, status, created_at) values ($1,$2,$3,$4,$5,$6,${createdAt})`,
    [randomUUID(), eventId, code, name, type, status])
}
async function bet(eventId: string, status: string) {
  await pool!.query('insert into sports_bets values ($1, $2, $3)', [randomUUID(), eventId, status])
}
const statusOf = async (id: string) => (await pool!.query('select status from sports_events where id=$1', [id])).rows[0].status
const STARTED = `timezone('utc', now()) - interval '2 hours'`

test('PostgreSQL: candidates are active, started events with no open bets', { skip: !local }, async () => {
  const noBets = await event(STARTED)
  const settledOnly = await event(STARTED); await bet(settledOnly, 'won'); await bet(settledOnly, 'cancelled'); await bet(settledOnly, 'void')
  const openMatched = await event(STARTED); await bet(openMatched, 'lost'); await bet(openMatched, 'matched')
  const openUnmatched = await event(STARTED); await bet(openUnmatched, 'unmatched')
  await event(`timezone('utc', now()) + interval '1 hour'`) // not started (would look started if read as IST)
  await event(STARTED, 'inactive')
  const ids = (await repo.listEventAutoCloseCandidates(500, exec)).map((row) => row.eventId).sort()
  assert.deepEqual(ids, [noBets, settledOnly].sort())
})

test('PostgreSQL: a candidate carries sport, league, UTC start and its Match Odds codes, active and newest first', { skip: !local }, async () => {
  const id = await event(`'2026-01-02 03:50:00'`)
  await market(id, 'Bookmaker', 'bookmaker', 'bm-1')
  await market(id, ' Match   Odds ', 'match_odds', '1.old', 'active', `'2026-01-01'`)
  await market(id, 'Match Odds', 'match_odds', '1.new', 'active', `'2026-01-02'`)
  await market(id, 'Match Odds', 'match_odds', '1.disabled', 'inactive', `'2026-01-03'`)
  const noMatchOdds = await event(`'2026-01-02 04:00:00'`)
  await market(noMatchOdds, 'Bookmaker', 'bookmaker', 'bm-2')
  const [newest, older] = await repo.listEventAutoCloseCandidates(500, exec)
  assert.equal(newest.eventId, noMatchOdds, 'most recent first')
  assert.deepEqual(newest.matchOddsCodes, [])
  assert.equal(older.eventId, id)
  assert.equal(older.sportCode, '4')
  assert.equal(older.leagueCode, '12345')
  assert.equal(older.startTime.toISOString(), '2026-01-02T03:50:00.000Z')
  assert.deepEqual(older.matchOddsCodes, ['1.new', '1.old', '1.disabled'])
})

test('PostgreSQL: closing sets the event inactive once and audits why', { skip: !local }, async () => {
  const id = await event(STARTED)
  assert.equal(await repo.closeFinishedEvent(id, { reason: 'match_odds_closed', matchOddsSnapshot: 'closed' }, exec), true)
  assert.equal(await statusOf(id), 'inactive')
  assert.equal(await repo.closeFinishedEvent(id, { reason: 'match_odds_closed' }, exec), false, 'already inactive')
  const audits = (await pool!.query('select actor_id, action, resource_type, resource_id, before, after from audit_logs')).rows
  assert.equal(audits.length, 1)
  assert.deepEqual(audits[0], {
    actor_id: 'auto:event-close', action: 'autoCloseEvent', resource_type: 'event', resource_id: id,
    before: { status: 'active' }, after: { status: 'inactive', reason: 'match_odds_closed', matchOddsSnapshot: 'closed' },
  })
})

test('PostgreSQL: an open bet placed after listing keeps the event active', { skip: !local }, async () => {
  const id = await event(STARTED)
  assert.equal((await repo.listEventAutoCloseCandidates(500, exec)).length, 1)
  await bet(id, 'matched')
  assert.equal(await repo.closeFinishedEvent(id, { reason: 'left_provider_feed' }, exec), false)
  assert.equal(await statusOf(id), 'active')
  assert.equal((await pool!.query('select count(*)::int as n from audit_logs')).rows[0].n, 0)
})

test('PostgreSQL: closing waits for an in-flight bet (FOR SHARE on the event) and then keeps the event', { skip: !local }, async () => {
  const id = await event(STARTED)
  const placement = new pg.Client({ connectionString: databaseUrl, options: sessionOptions })
  await placement.connect()
  try {
    await placement.query('begin')
    assert.equal((await placement.query('select status from sports_events where id=$1 for share', [id])).rows[0].status, 'active')
    await placement.query('insert into sports_bets values ($1, $2, $3)', [randomUUID(), id, 'matched'])
    let settled = false
    const closing = repo.closeFinishedEvent(id, { reason: 'left_provider_feed' }, exec).finally(() => { settled = true })
    await new Promise((resolve) => setTimeout(resolve, 300))
    assert.equal(settled, false, 'close waits while the bet transaction is open')
    await placement.query('commit')
    assert.equal(await closing, false)
    assert.equal(await statusOf(id), 'active')
  } finally {
    await placement.end()
  }
})

test('PostgreSQL: a bet that starts after the close reads the event as inactive', { skip: !local }, async () => {
  const id = await event(STARTED)
  assert.equal(await repo.closeFinishedEvent(id, { reason: 'match_odds_closed' }, exec), true)
  assert.equal((await pool!.query('select status from sports_events where id=$1 for share', [id])).rows[0].status, 'inactive')
})

test('PostgreSQL: a rollback that reopened bets reactivates a closed event, and only then', { skip: !local }, async () => {
  const id = await event(STARTED)
  assert.equal(await repo.closeFinishedEvent(id, { reason: 'match_odds_closed' }, exec), true)
  assert.equal(await repo.reopenEventWithOpenBets(id, '7', exec), false, 'no open bets: stays closed')
  await bet(id, 'matched')
  assert.equal(await repo.reopenEventWithOpenBets(id, '7', exec), true)
  assert.equal(await statusOf(id), 'active')
  assert.equal(await repo.reopenEventWithOpenBets(id, '7', exec), false, 'already active')
  const audit = (await pool!.query(`select actor_id, after from audit_logs where action='reopenEventWithOpenBets'`)).rows
  assert.deepEqual(audit, [{ actor_id: '7', after: { status: 'active', reason: 'result_rollback' } }])
})
