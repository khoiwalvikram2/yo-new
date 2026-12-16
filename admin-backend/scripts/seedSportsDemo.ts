/**
 * Seeds sports demo data (sportsDemoPlan.ts) for the demo whitelabel "Demo Club" into the LOCAL gd_dev only, so the
 * sports pages, the bet list, live analysis and the dashboard's sports figures show real rows. Like the 30-day
 * demo seed it follows, it connects to the unix socket in /tmp on port 5434, proves that is gd_dev, and refuses
 * anything else; it never reads DATABASE_URL.
 *
 *   npx tsx scripts/seedSportsDemo.ts           dry run: inserts in a transaction, prints the counts, rolls back
 *   npx tsx scripts/seedSportsDemo.ts --apply   the same, committed
 *
 * Idempotent: every row has a fixed id and goes in with ON CONFLICT DO NOTHING, so a second run adds nothing.
 * shortcut: the bets move no wallet money (no ledger rows), so a player's wallet history does not show them;
 * write them through the betting service if the demo ever needs balances that include sports.
 * Afterwards regenerate the whitelabel's daily snapshots (scripts/generateSnapshots.ts) so past days count them.
 */
import pg from 'pg'
import { planSportsDemo, type SportsDemoPlan } from './sportsDemoPlan.js'

const TENANT = 'demo-club'
const CONN = { host: '/tmp', port: 5434, database: 'gd_dev', user: process.env.USER }
const APPLY = process.argv.includes('--apply')
const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString())
/** sports catalog times are `timestamp without time zone`, read back as UTC. */
const utc = (t: number) => new Date(t).toISOString().replace('Z', '')

async function connectGuarded(): Promise<pg.Client> {
  const client = new pg.Client(CONN)
  await client.connect()
  const { rows } = await client.query(
    `select current_database() as db, current_setting('port') as port, current_setting('unix_socket_directories') as dirs, inet_server_addr() as addr`,
  )
  const r = rows[0]
  if (!(r.db === 'gd_dev' && r.port === '5434' && r.addr === null && String(r.dirs).includes('/tmp'))) {
    await client.end()
    throw new Error(`REFUSING: connected to ${JSON.stringify(r)}, not the local gd_dev on port 5434`)
  }
  return client
}

/** INSERT ... SELECT from a JSON array, skipping rows that are already there; answers how many went in. */
async function insert(client: pg.Client, table: string, rows: Array<Record<string, unknown>>): Promise<number> {
  if (!rows.length) return 0
  const list = Object.keys(rows[0]).map((c) => `"${c}"`).join(', ')
  let added = 0
  for (let i = 0; i < rows.length; i += 1000) {
    const result = await client.query(
      `insert into "${table}" (${list}) select ${list} from json_populate_recordset(null::"${table}", $1::json) on conflict do nothing`,
      [JSON.stringify(rows.slice(i, i + 1000))],
    )
    added += result.rowCount ?? 0
  }
  return added
}

async function write(client: pg.Client, plan: SportsDemoPlan, adminId: string) {
  const active = (phase: string) => (phase === 'settled' ? 'inactive' : 'active')
  const phaseOf = new Map(plan.events.map((e) => [e.id, e.phase]))
  return {
    sports: await insert(client, 'sports', plan.sports.map((s) => ({ id: s.id, sport_code: s.code, key: s.code, name: s.name, sort: s.sort, status: 'active' }))),
    sports_leagues: await insert(client, 'sports_leagues', plan.leagues.map((l) => ({ id: l.id, sport_id: l.sportId, league_code: l.code, key: l.code, name: l.name, sort: l.sort, status: 'active' }))),
    sports_events: await insert(client, 'sports_events', plan.events.map((e) => ({ id: e.id, league_id: e.leagueId, event_code: e.code, key: e.code, name: e.name, start_time: utc(e.startTime), status: active(e.phase) }))),
    sports_markets: await insert(client, 'sports_markets', plan.markets.map((m) => ({ id: m.id, event_id: m.eventId, market_code: m.code, name: m.name, type: m.type, status: active(phaseOf.get(m.eventId)!) }))),
    sports_runners: await insert(client, 'sports_runners', plan.markets.flatMap((m) => m.runners.map((r) => ({ id: r.id, market_id: m.id, selection_code: r.code, name: r.name, sort: r.sort, status: 'active' })))),
    sports_results: await insert(client, 'sports_results', plan.results.map((r) => ({
      id: r.id, tenant: TENANT, whitelabel_id: TENANT, is_global: false, sport_id: r.sportId, league_id: r.leagueId, event_id: r.eventId,
      market_id: r.marketId, market_type: r.marketType, runner_id: r.runnerId, selection_name: r.selectionName, declared_by: adminId,
      declared_at: iso(r.declaredAt), idempotency_key: r.idempotencyKey, created_at: iso(r.declaredAt),
    }))),
    sports_bets: await insert(client, 'sports_bets', plan.bets.map((b) => ({
      id: b.id, tenant: TENANT, whitelabel_id: TENANT, user_id: b.userId, sport_id: b.sportId, league_id: b.leagueId, event_id: b.eventId,
      market_id: b.marketId, runner_id: b.runnerId, selection_id: b.selectionId, side: b.side, price: b.price, size: b.stake, stake: b.stake,
      liability: b.liability, odds_size: b.oddsSize, status: b.status, matched_at: iso(b.createdAt), settled_at: iso(b.settledAt),
      result: b.status === 'matched' ? null : b.status, pl: b.pl, currency: 'INR', created_at: iso(b.createdAt), updated_at: iso(b.settledAt ?? b.createdAt),
    }))),
  }
}

async function main() {
  const client = await connectGuarded()
  try {
    const wl = await client.query(`select 1 from whitelabels where id = $1`, [TENANT])
    if (!wl.rowCount) throw new Error(`whitelabel ${TENANT} not found: run the Demo Club seed first`)
    const admin = await client.query(`select u.id from users u join user_roles ur on ur.user_id = u.id and ur.tenant = u.tenant where u.tenant = $1 order by u.id limit 1`, [TENANT])
    if (!admin.rowCount) throw new Error(`${TENANT} has no admin user to declare the results`)
    // Players only: staff hold a role in their tenant.
    const players = await client.query(
      `select u.id, u.created_at from users u where u.tenant = $1 and not exists (select 1 from user_roles ur where ur.user_id = u.id and ur.tenant = u.tenant) order by u.id`,
      [TENANT],
    )
    const plan = planSportsDemo(Date.now(), players.rows.map((p) => ({ id: Number(p.id), createdAt: new Date(p.created_at).getTime() })))
    await client.query('begin')
    const added = await write(client, plan, String(admin.rows[0].id))
    await client.query(APPLY ? 'commit' : 'rollback')
    console.log(APPLY ? 'APPLIED' : 'DRY RUN (rolled back; pass --apply to keep)', JSON.stringify({ planned: { events: plan.events.length, bets: plan.bets.length }, added }))
  } catch (error) {
    await client.query('rollback').catch(() => {})
    throw error
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
