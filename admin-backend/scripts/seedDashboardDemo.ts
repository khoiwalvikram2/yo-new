/**
 * Seeds dashboard demo data (dashboardDemoPlan.ts) for the demo whitelabel "Demo Club" into the LOCAL gd_dev only:
 * from 2026-12-06 (IST) to now, approved deposits and completed withdrawals, a pending queue, daily sign-ups with
 * first deposits, settled casino rounds and settled sports bets, so Today, 7 days and 30 days all show figures.
 * Like the other demo seeds it connects to the unix socket in /tmp on port 5434, proves that is gd_dev, and
 * refuses anything else; it never reads DATABASE_URL.
 *
 * Not seeded: Matka (no matkas exist locally) and agents. Bonus-wallet bets are not seeded either (casino rounds
 * are cash only); sports bets move no wallet money, as in seedSportsDemo.ts.
 *
 *   npx tsx scripts/seedDashboardDemo.ts           dry run: inserts in a transaction, prints the counts, rolls back
 *   npx tsx scripts/seedDashboardDemo.ts --apply   the same, committed
 *
 * Idempotent: every request, bet and sign-up has a fixed key (reference_id / note / transaction_id / email / uuid)
 * and a row already there is skipped together with its ledger lines, so a second run adds nothing for seeded slots.
 * Money mirrors the real chains: a deposit is a ledger_entries 'credit' (base USD, meta with depositRequestId), a
 * wallet_ledger line and the request APPROVED with wallet_txn_id; a withdrawal a 'withdrawal_pending' line at the
 * request and a 'withdrawal_completed' line at completion; each wallet's balance chain continues after its latest row.
 * Afterwards regenerate the whitelabel's daily snapshots (scripts/generateSnapshots.ts) so past days count them.
 */
import { createHash } from 'node:crypto'
import pg from 'pg'
import { demoId, planDashboardDemo, USD_RATE, type DemoMove, type SportsPick } from './dashboardDemoPlan.js'

const TENANT = 'demo-club'
const SEED = 20261216
const CONN = { host: '/tmp', port: 5434, database: 'gd_dev', user: process.env.USER }
const APPLY = process.argv.includes('--apply')
const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString())
const r2 = (x: number) => Math.round(x * 100) / 100
const digits = (key: string) => String(parseInt(createHash('md5').update(key).digest('hex').slice(0, 12), 16)).slice(0, 12).padStart(12, '0')
const emailOf = (key: string) => `demo.dash.${key}@demo.localhost`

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

/** INSERT ... SELECT from a JSON array, skipping rows already there; answers how many went in. */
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

/** One row in, its id back. */
async function insertOne(client: pg.Client, table: string, row: Record<string, unknown>): Promise<number> {
  const list = Object.keys(row).map((c) => `"${c}"`).join(', ')
  const { rows } = await client.query(`insert into "${table}" (${list}) select ${list} from json_populate_record(null::"${table}", $1::json) returning id`, [JSON.stringify(row)])
  return rows[0].id
}

async function keysOf(client: pg.Client, sql: string): Promise<Set<string>> {
  return new Set((await client.query(sql, [TENANT])).rows.map((r) => String(r.k)))
}

async function main() {
  const client = await connectGuarded()
  try {
    const wl = await client.query(`select 1 from whitelabels where id = $1`, [TENANT])
    if (!wl.rowCount) throw new Error(`whitelabel ${TENANT} not found: run the Demo Club seed first`)
    const admin = await client.query(`select u.id, u.password_hash from users u join user_roles ur on ur.user_id = u.id and ur.tenant = u.tenant where u.tenant = $1 order by u.id limit 1`, [TENANT])
    if (!admin.rowCount) throw new Error(`${TENANT} has no admin user to review the requests`)
    const reviewerId = admin.rows[0].id as number
    const players = await client.query(
      `select u.id from users u where u.tenant = $1 and u.username not like 'demo\\_dash\\_%' and not exists (select 1 from user_roles ur where ur.user_id = u.id and ur.tenant = u.tenant) order by u.id`,
      [TENANT],
    )
    const picks: SportsPick[] = []
    const catalog = await client.query(
      `select l.sport_id, e.league_id, e.id as event_id, m.id as market_id, r.id as runner_id, r.selection_code
       from sports_runners r join sports_markets m on m.id = r.market_id join sports_events e on e.id = m.event_id join sports_leagues l on l.id = e.league_id
       where m.type = 'match_odds' order by r.id limit 80`,
    )
    picks.push(...catalog.rows.map((c) => ({ sportId: c.sport_id, leagueId: c.league_id, eventId: c.event_id, marketId: c.market_id, runnerId: c.runner_id, selectionId: String(c.selection_code) })))

    const now = Date.now()
    const plan = planDashboardDemo(now, SEED, players.rows.map((p) => ({ id: Number(p.id) })), picks)
    await client.query('begin')
    const added: Record<string, number> = {}

    // Sign-ups: users and their wallets, then every ref's user and wallet id.
    added.users = await insert(client, 'users', plan.signups.map((s) => ({
      tenant: TENANT, email: emailOf(s.key), name: `Demo Signup ${s.key}`, username: `demo_dash_${s.key.replace(/\W/g, '_')}`,
      phone: `+9190002${digits(s.key).slice(0, 5)}`, password_hash: admin.rows[0].password_hash, remark: 'Demo data',
      created_at: iso(s.createdAt), last_login_at: iso(s.createdAt),
    })))
    const userRows = await client.query(`select id, email, username from users where tenant = $1 and (username like 'demo\\_dash\\_%' or id = any($2::int[]))`, [TENANT, players.rows.map((p) => p.id)])
    const idOf = new Map<string, number>(players.rows.map((p) => [`u${p.id}`, Number(p.id)]))
    for (const s of plan.signups) {
      const u = userRows.rows.find((r) => r.email === emailOf(s.key))
      if (!u) throw new Error(`sign-up ${s.key} not found after insert`)
      idOf.set(s.ref, u.id)
    }
    const have = new Set((await client.query(`select user_id from wallets where tenant = $1`, [TENANT])).rows.map((r) => Number(r.user_id)))
    added.wallets = await insert(client, 'wallets', [...new Set(idOf.values())].filter((id) => !have.has(id)).map((id) => ({ tenant: TENANT, user_id: id, currency: 'INR' })))
    const wallets = await client.query(`select id, user_id, cash from wallets where tenant = $1 and user_id = any($2::int[])`, [TENANT, [...idOf.values()]])
    const walletOf = new Map(wallets.rows.map((w) => [Number(w.user_id), { id: Number(w.id), cash: Number(w.cash) }]))
    const payoutOf = new Map((await client.query(`select user_id, min(id) as id from user_payout_accounts where tenant = $1 group by 1`, [TENANT])).rows.map((r) => [Number(r.user_id), Number(r.id)]))
    const wallet = (ref: string) => walletOf.get(idOf.get(ref)!)!

    // Requests first (new ones only), so their ledger lines can name them.
    const haveDep = await keysOf(client, `select reference_id as k from deposit_requests where tenant = $1 and reference_id like 'dash:%'`)
    const haveWd = await keysOf(client, `select note as k from withdrawal_requests where tenant = $1 and note like 'dash:%'`)
    const haveBet = await keysOf(client, `select transaction_id as k from casino_bets where tenant = $1 and transaction_id like 'dash-tx-%'`)
    const reqId = new Map<string, number>()
    const reqRow = new Map<string, Record<string, unknown>>() // the balance/ledger fields to fill in once the ledger line exists
    let nDep = 0
    let nWd = 0
    for (const d of plan.deposits) {
      if (haveDep.has(`dash:${d.key}`)) continue
      reqId.set(d.key, await insertOne(client, 'deposit_requests', {
        tenant: TENANT, user_id: idOf.get(d.ref), amount: d.amount, currency: 'INR', method: d.method, utr: digits(d.key), reference_id: `dash:${d.key}`,
        proof_key: `demo/proof/dash-${d.key}.jpg`, status: d.status, reviewer_id: d.status === 'APPROVED' ? reviewerId : null, reviewed_at: iso(d.reviewedAt),
        created_at: iso(d.createdAt), updated_at: iso(d.reviewedAt ?? d.createdAt),
      }))
      nDep++
    }
    for (const w of plan.withdrawals) {
      if (haveWd.has(`dash:${w.key}`)) continue
      const wal = wallet(w.ref)
      reqId.set(w.key, await insertOne(client, 'withdrawal_requests', {
        tenant: TENANT, user_id: idOf.get(w.ref), wallet_id: wal.id, payout_account_id: payoutOf.get(idOf.get(w.ref)!) ?? null, amount: w.amount, currency: 'INR',
        status: w.status, reviewer_id: w.status === 'COMPLETED' ? reviewerId : null, reviewed_at: iso(w.reviewedAt), note: `dash:${w.key}`,
        created_at: iso(w.createdAt), updated_at: iso(w.reviewedAt ?? w.createdAt),
      }))
      nWd++
    }
    added.deposit_requests = nDep
    added.withdrawal_requests = nWd

    // Casino rounds and sports bets (the bets themselves).
    const gameByKey = new Map(plan.casino.map((b) => [b.key, b]))
    const newBets = plan.casino.filter((b) => !haveBet.has(`dash-tx-${b.key}`))
    added.casino_bets = await insert(client, 'casino_bets', newBets.map((b) => ({
      id: demoId(b.key), tenant: TENANT, whitelabel_id: TENANT, user_id: idOf.get(b.ref), game_id: b.gameId, game_name: b.gameName, provider_id: 2,
      vendor_id: b.vendorId, vendor_name: b.vendorName, stake: b.stake, payout: b.payout, win_amount: b.payout, net_amount: r2(b.payout - b.stake),
      status: b.payout > 0 ? 'won' : 'lost', game_round_id: `DR-${digits(b.key)}`, transaction_id: `dash-tx-${b.key}`,
      result_transaction_id: `dash-tx-${b.key}${b.payout > 0 ? '-w' : '-r'}`, settled_at: iso(b.settledAt), wallet_type: 'cash', currency: 'INR',
      created_at: iso(b.createdAt), updated_at: iso(b.settledAt),
    })))
    added.sports_bets = await insert(client, 'sports_bets', plan.sports.map((b) => ({
      id: demoId(b.key), tenant: TENANT, whitelabel_id: TENANT, user_id: idOf.get(b.ref), sport_id: b.pick.sportId, league_id: b.pick.leagueId, event_id: b.pick.eventId,
      market_id: b.pick.marketId, runner_id: b.pick.runnerId, selection_id: b.pick.selectionId, side: b.side, price: b.price, size: b.stake, stake: b.stake,
      liability: b.liability, status: b.status, matched_at: iso(b.createdAt), settled_at: iso(b.settledAt), result: b.status === 'matched' ? null : b.status,
      pl: b.pl, currency: 'INR', created_at: iso(b.createdAt), updated_at: iso(b.settledAt ?? b.createdAt),
    })))

    // Ledger lines in time order, so each wallet's chain continues from its latest balance.
    const isNew = (m: DemoMove) => (m.kind === 'casino_bet' || m.kind === 'casino_win' ? !haveBet.has(`dash-tx-${m.entity}`) : reqId.has(m.entity))
    const run = new Map<number, number>()
    const walletLines: Array<Record<string, unknown>> = []
    const requestFix: Array<{ table: string; id: number; set: Record<string, unknown> }> = []
    let nEntries = 0
    for (const m of plan.moves.filter(isNew)) {
      const wal = wallet(m.ref)
      const before = run.get(wal.id) ?? wal.cash
      const after = r2(before + m.amount)
      if (after < 0) throw new Error(`wallet ${wal.id} would go negative at ${new Date(m.at).toISOString()}`)
      run.set(wal.id, after)
      const userId = idOf.get(m.ref)!
      const at = iso(m.at)
      const base = { tenant: TENANT, wallet_id: wal.id, created_at: at }
      const line = (category: string, direction: string, description: string, refType: string, refId: string, meta: unknown) =>
        walletLines.push({ ...base, user_id: userId, wallet_type: 'cash', category, direction, amount: Math.abs(m.amount), balance_before: before, balance_after: after, description, reference_type: refType, reference_id: refId, meta })
      const entry = async (type: string, amount: number, meta: unknown) => {
        nEntries++
        return insertOne(client, 'ledger_entries', { ...base, type, amount, balance_before: before, balance_after: after, meta })
      }
      if (m.kind === 'deposit') {
        const d = plan.deposits.find((x) => x.key === m.entity)!
        const id = reqId.get(m.entity)!
        const meta = { type: 'deposit', method: d.method, currency: 'INR', baseAmount: r2(d.amount / USD_RATE), baseCurrency: 'USD', originalAmount: d.amount, depositRequestId: id, originalCurrency: 'INR' }
        const txn = await entry('credit', r2(d.amount / USD_RATE), meta)
        line('deposit', 'credit', 'deposit', 'deposit_request', String(id), meta)
        requestFix.push({ table: 'deposit_requests', id, set: { wallet_txn_id: txn, balance_before: before, balance_after: after } })
      } else if (m.kind === 'withdrawal_pending') {
        const id = reqId.get(m.entity)!
        const meta = { method: 'BANK', payoutAccountId: payoutOf.get(userId) ?? null }
        const txn = await entry('withdrawal_pending', m.amount, meta)
        line('withdrawal_pending', 'debit', 'Withdrawal request', 'withdrawal_request', String(id), meta)
        requestFix.push({ table: 'withdrawal_requests', id, set: { ledger_txn_id: txn, balance_before: before, balance_after: after } })
      } else if (m.kind === 'withdrawal_completed') {
        const id = reqId.get(m.entity)!
        line('withdrawal_completed', 'credit', 'Withdrawal completed', 'withdrawal_request', String(id), { status: 'COMPLETED', withdrawalId: id })
      } else {
        const b = gameByKey.get(m.entity)!
        const meta = { type: m.kind, gameId: b.gameId, roundId: `DR-${digits(b.key)}`, gameName: b.gameName, vendorName: b.vendorName, walletType: 'cash', transactionId: `dash-tx-${b.key}${m.kind === 'casino_win' ? '-w' : ''}` }
        await entry(m.kind === 'casino_bet' ? 'debit' : 'credit', Math.abs(m.amount), meta)
        line(m.kind, m.kind === 'casino_bet' ? 'debit' : 'credit', m.kind === 'casino_bet' ? 'Casino bet' : 'Casino win', m.kind, `dash-tx-${b.key}`, meta)
      }
    }
    added.ledger_entries = nEntries
    added.wallet_ledger = await insert(client, 'wallet_ledger', walletLines)
    for (const f of requestFix) {
      const cols = Object.keys(f.set)
      await client.query(`update "${f.table}" set ${cols.map((c, i) => `"${c}" = $${i + 2}`).join(', ')} where id = $1`, [f.id, ...cols.map((c) => f.set[c])])
    }
    for (const [id, cash] of run) await client.query(`update wallets set cash = $2 where id = $1`, [id, cash])

    await client.query(APPLY ? 'commit' : 'rollback')
    console.log(APPLY ? 'APPLIED' : 'DRY RUN (rolled back; pass --apply to keep)', JSON.stringify({ planned: { signups: plan.signups.length, deposits: plan.deposits.length, withdrawals: plan.withdrawals.length, casino: plan.casino.length, sports: plan.sports.length }, added }))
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
