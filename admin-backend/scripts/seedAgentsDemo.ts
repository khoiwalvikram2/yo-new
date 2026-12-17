/**
 * Seeds agents demo data (agentsDemoPlan.ts) for "Demo Club" into the LOCAL gd_dev only, so the admin Agents tab
 * and the Chips downline have rows: 12 agents (3 schemes, 3 levels) with credentials, hierarchy closure, commission /
 * sharing configs, chip balances (credit agents, with an OPENING chip-ledger line), some of the existing demo players
 * assigned to them (users.agent_id; the rest stay direct), commission lines per domain derived from those players'
 * real demo bets, and a few settlements. Run seedDashboardDemo.ts first. Connects like it: unix socket, port 5434,
 * proves it is gd_dev, never reads DATABASE_URL.
 *
 *   npx tsx scripts/seedAgentsDemo.ts           dry run: rolls back, prints the counts
 *   npx tsx scripts/seedAgentsDemo.ts --apply   the same, committed
 *
 * Idempotent: agents have fixed uuids and usernames, ledger / settlement rows fixed keys; reruns add nothing.
 */
import pg from 'pg'
import { demoId, FIRST_DAY, DAY } from './dashboardDemoPlan.js'
import { AGENTS, SETTLEMENTS, agentOfPlayer, windowMs } from './agentsDemoPlan.js'

const TENANT = 'demo-club'
const CONN = { host: '/tmp', port: 5434, database: 'gd_dev', user: process.env.USER }
const APPLY = process.argv.includes('--apply')
const id = (key: string) => demoId(`agent:${key}`)
const iso = (t: number) => new Date(t).toISOString()
const r2 = (x: number) => Math.round(x * 100) / 100

async function main() {
  const c = new pg.Client(CONN)
  await c.connect()
  const g = (await c.query(`select current_database() db, current_setting('port') port, current_setting('unix_socket_directories') dirs, inet_server_addr() addr`)).rows[0]
  if (!(g.db === 'gd_dev' && g.port === '5434' && g.addr === null && String(g.dirs).includes('/tmp'))) { await c.end(); throw new Error(`REFUSING: ${JSON.stringify(g)}`) }
  try {
    const admin = await c.query(`select u.password_hash from users u join user_roles ur on ur.user_id = u.id and ur.tenant = u.tenant where u.tenant = $1 order by u.id limit 1`, [TENANT])
    if (!admin.rowCount) throw new Error(`${TENANT} has no admin user (run the Demo Club seed first)`)
    const now = Date.now()
    const added: Record<string, number> = {}
    const n = async (key: string, sql: string, params: unknown[]) => { added[key] = (added[key] ?? 0) + ((await c.query(sql, params)).rowCount ?? 0) }
    await c.query('begin')

    for (const a of AGENTS) { // parents come first in the list
      const created = iso(now - a.ageDays * DAY)
      await n('agents', `insert into agents (id, tenant_id, scheme_type, allowed_domains, status, phone, parent_agent_id, level_index, credit_used, credit_available, chip_balance, created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,0,0,$9,$10) on conflict do nothing`,
        [id(a.key), TENANT, a.scheme, ['sports', 'casino'], a.status, `+9190003${String(AGENTS.indexOf(a)).padStart(5, '0')}`, a.parent ? id(a.parent) : null, a.level, a.chips, created])
      await n('agent_credentials', `insert into agent_credentials (agent_id, tenant_id, username, password_hash) values ($1,$2,$3,$4) on conflict do nothing`, [id(a.key), TENANT, a.username, admin.rows[0].password_hash])
      // closure: itself at depth 0, every ancestor at its distance
      for (let p: string | null = a.key, d = 0; p; p = AGENTS.find((x) => x.key === p)!.parent, d++)
        await n('closure', `insert into agent_hierarchy_closure (ancestor_id, descendant_id, depth) select $1::uuid,$2::uuid,$3::int where not exists (select 1 from agent_hierarchy_closure where ancestor_id=$1 and descendant_id=$2)`, [id(p), id(a.key), d])
      if (a.scheme !== 'CREDIT') for (const dom of ['sports', 'casino'])
        await n('configs', a.scheme === 'SHARING'
          ? `insert into agent_sharing_config (agent_id, domain, share_rate, effective_from) select $1::uuid,$2::text,$3::numeric,$4::timestamptz where not exists (select 1 from agent_sharing_config where agent_id=$1 and domain=$2)`
          : `insert into agent_commission_config (agent_id, domain, commission_rate, effective_from) select $1::uuid,$2::text,$3::numeric,$4::timestamptz where not exists (select 1 from agent_commission_config where agent_id=$1 and domain=$2)`,
        [id(a.key), dom, a.rate, created])
      if (a.chips > 0)
        await n('chip_ledger', `insert into credit_chip_ledger (tenant_id, transfer_id, account_type, account_id, counterparty_type, counterparty_id, kind, amount, balance_before, balance_after, remark, created_by_type, created_at)
          select $1::text,$2::uuid,'agent'::credit_entity_type,$3::text,'whitelabel'::credit_entity_type,$1::text,'OPENING'::chip_movement_kind,$4::numeric,0,$4::numeric,'Demo opening chips','admin',$5::timestamptz where not exists (select 1 from credit_chip_ledger where transfer_id=$2)`, [TENANT, demoId(`chips:${a.key}`), id(a.key), a.chips, created])
    }

    // Players: the same player always lands under the same agent (or stays direct).
    const players = (await c.query(`select u.id from users u where u.tenant=$1 and not exists (select 1 from user_roles ur where ur.user_id=u.id and ur.tenant=u.tenant) and (u.agent_id is null or u.agent_id = any($2::uuid[]))`, [TENANT, AGENTS.map((a) => id(a.key))])).rows
    const byAgent = new Map<string, number[]>()
    for (const p of players) { const k = agentOfPlayer(Number(p.id)); if (k) byAgent.set(k, [...(byAgent.get(k) ?? []), Number(p.id)]) }
    for (const [k, ids] of byAgent) await n('players_assigned', `update users set agent_id=$1 where tenant=$2 and id = any($3::int[]) and agent_id is distinct from $1`, [id(k), TENANT, ids])
    // The real path (playerTypeForAgentScheme) types a player by its agent's scheme; only the type is set, no wallet fields.
    const typeOf = { CREDIT: 'AGENT_CREDIT', SHARING: 'SHARING_AGENT_PLAYER', COMMISSION: 'COMMISSION_AGENT_PLAYER' } as const
    for (const [k, ids] of byAgent) await n('players_typed', `update users set player_type=$1::player_type where tenant=$2 and id = any($3::int[]) and player_type is distinct from $1::player_type`, [typeOf[AGENTS.find((x) => x.key === k)!.scheme], TENANT, ids])

    // Commission lines: rate x the house result of the agent's own players in each window, per domain.
    for (const [from, to] of windowMs(FIRST_DAY)) {
      const ggr = await c.query(
        `select u.agent_id::text agent, 'casino' dom, sum(b.stake - coalesce(b.payout, b.win_amount, 0)) g from casino_bets b join users u on u.id=b.user_id
           where u.tenant=$1 and u.agent_id = any($4::uuid[]) and b.status in ('won','lost') and b.created_at >= $2 and b.created_at < $3 group by 1
         union all
         select u.agent_id::text, 'sports', -sum(b.pl) from sports_bets b join users u on u.id=b.user_id
           where u.tenant=$1 and u.agent_id = any($4::uuid[]) and b.status in ('won','lost') and b.created_at >= $2 and b.created_at < $3 group by 1`,
        [TENANT, iso(from), iso(to), AGENTS.map((a) => id(a.key))])
      for (const r of ggr.rows) {
        const a = AGENTS.find((x) => id(x.key) === r.agent)!
        const amount = r2(a.rate * Number(r.g))
        if (a.scheme !== 'COMMISSION' || amount <= 0 || to < now - a.ageDays * DAY) continue // nothing before the agent existed
        await n('commission_lines', `insert into agent_ledger (agent_id, domain, period_from, period_to, line_type, amount, currency, ref_key, meta, created_at)
          values ($1,$2,$3,$4,'COMMISSION',$5,'INR',$6,$7,$4) on conflict do nothing`,
          [r.agent, r.dom, iso(from), iso(to), amount, `demo-agents:${a.key}:${r.dom}:${from}`, JSON.stringify({ rate: a.rate, ggr: r2(Number(r.g)) })])
      }
    }

    for (const s of SETTLEMENTS)
      await n('settlements', `insert into agent_settlement_transactions (tenant, agent_id, settlement_type, amount, direction, notes, created_at)
        select $1::text,$2::uuid,'P_L',$3::numeric,$4::text,$5::text,$6::timestamptz where not exists (select 1 from agent_settlement_transactions where agent_id=$2 and notes=$5)`,
        [TENANT, id(s.agent), s.amount, s.direction, s.notes, iso(now - s.ageDays * DAY)])

    await c.query(APPLY ? 'commit' : 'rollback')
    console.log(APPLY ? 'APPLIED' : 'DRY RUN (rolled back; pass --apply to keep)', JSON.stringify(added))
  } catch (e) {
    await c.query('rollback').catch(() => {})
    throw e
  } finally {
    await c.end()
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
