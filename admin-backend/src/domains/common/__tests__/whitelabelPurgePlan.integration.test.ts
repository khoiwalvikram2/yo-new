/**
 * purge:whitelabel end to end on the isolated QA database (tmp/matka-test-database-2026-10-25.json), never the main
 * one: two whitelabels are seeded with agents, players, wallets, bets, chip statements and the tables that hang off
 * them; one is purged; nothing of it may remain and the other must be untouched. Each test runs in a transaction that
 * is rolled back.
 * Run (from the repo root), through the QA launcher:
 *   node --env-file=admin-backend/.env <qa-run.mjs> --fixture src/domains/common/__tests__/whitelabelPurgePlan.integration.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, fixture, t } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
import type { PurgeQuery } from '../whitelabelPurgePlan.js'

const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { runWhitelabelPurge } = await import('../whitelabelPurgePlan.js')
const { sql } = await import('drizzle-orm')

test.before(() => guard(pool))
test.after(async () => {
  const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js').catch(() => ({ closeRedisEmitter: async () => {} }))
  await closeRedisEmitter().catch(() => {})
  await pool.end()
})

/** The runner's pg-style query, sent through the test's drizzle transaction ($n become bound parameters). */
const queryOf = (tx: any): PurgeQuery => async (text, params = []) => {
  const parts = text.split(/\$(\d+)/)
  const chunks = parts.map((part, i) => (i % 2 ? sql`${params[Number(part) - 1]}` : sql.raw(part)))
  const r: any = await tx.execute(sql.join(chunks, sql.raw('')))
  return { rows: r.rows, rowCount: r.rowCount }
}
const one = async (tx: any, q: any) => (((await tx.execute(q)) as any).rows[0] ?? {}) as any
const id = async (tx: any, q: any) => (await one(tx, q)).id

/** Shared catalogue rows (not any whitelabel's): a casino provider, vendor and game. */
async function catalogue(tx: any) {
  const key = 'wlpurge-' + randomUUID().slice(0, 8)
  const providerId = await id(tx, sql`INSERT INTO casino_api_providers (key, name) VALUES (${key}, 'Purge QA provider') RETURNING id`)
  const vendorId = await id(tx, sql`INSERT INTO casino_vendors (name, slug) VALUES ('Purge QA vendor', ${key}) RETURNING id`)
  const gameId = await id(tx, sql`INSERT INTO casino_games (api_provider_id, vendor_id, main_category, external_id, name, slug)
    VALUES (${providerId}, ${vendorId}, 'casino', ${key}, 'Purge QA game', ${key}) RETURNING id`)
  return { vendorId, gameId }
}

/** One whitelabel with an agent tree, players, money, bets and the dependent tables without a tenant column. */
async function seedWhitelabel(tx: any, game: { vendorId: number; gameId: number }) {
  const f = await fixture(tx)
  const W = f.tenant
  const root = await f.agent('CREDIT')
  const child = await f.agent('CREDIT', root)
  await tx.insert(t.agentCredentials).values({ agentId: root.id, tenantId: W, username: 'wlp' + randomUUID().slice(0, 8), passwordHash: 'x' })
  const p1 = await f.player('AGENT_CREDIT', child)
  const p2 = await f.player('REGULAR')
  const wallet = await id(tx, sql`SELECT id FROM wallets WHERE user_id = ${p1.id}`)
  await tx.execute(sql`INSERT INTO ledger_entries (tenant, wallet_id, type, amount) VALUES (${W}, ${wallet}, 'credit', 100)`)

  // Chip statements: the pool gives the root agent chips, the root gives the child some.
  for (const [account, accountId, other, otherId, amount] of [
    ['agent', root.id, 'whitelabel', W, 30000], ['whitelabel', W, 'agent', root.id, -30000],
    ['agent', child.id, 'agent', root.id, 5000], ['agent', root.id, 'agent', child.id, -5000],
    ['player', String(p1.id), 'agent', child.id, 1000],
  ] as const) {
    await tx.execute(sql`INSERT INTO credit_chip_ledger (tenant_id, transfer_id, account_type, account_id, counterparty_type, counterparty_id, kind, amount, balance_before, balance_after)
      VALUES (${W}, ${randomUUID()}::uuid, ${account}::credit_entity_type, ${accountId}, ${other}::credit_entity_type, ${otherId}, 'DEPOSIT'::chip_movement_kind, ${amount}, 0, 0)`)
  }
  await tx.execute(sql`INSERT INTO agent_settlements (agent_id, period_from, period_to, total_amount, currency)
    VALUES (${child.id}::uuid, now() - interval '1 day', now(), 0, 'INR')`)

  // Bonuses: campaign (tenant) > award (no tenant) > wagering contribution (no tenant, two levels down).
  const campaign = await id(tx, sql`INSERT INTO bonus_campaigns (tenant, name, type) VALUES (${W}, 'Purge QA campaign', 'deposit') RETURNING id`)
  const award = await id(tx, sql`INSERT INTO bonus_awards (campaign_id, user_id, type) VALUES (${campaign}, ${p1.id}, 'deposit') RETURNING id`)
  await tx.execute(sql`INSERT INTO bonus_wagering_contributions (award_id, bet_ref, amount) VALUES (${award}, ${'bet-' + randomUUID()}, 10)`)

  // VIP: tier and member (tenant), their transactions and history (no tenant; NO ACTION foreign keys).
  const tier = await id(tx, sql`INSERT INTO vip_tiers (tenant, name, level, min_monthly_deposit, color) VALUES (${W}, 'Purge QA tier', 1, 0, '#000') RETURNING id`)
  const member = await id(tx, sql`INSERT INTO vip_members (tenant, user_id, user_name, tier_id) VALUES (${W}, ${String(p1.id)}, 'p1', ${tier}::uuid) RETURNING id`)
  await tx.execute(sql`INSERT INTO vip_transactions (member_id, type, points, description, balance_before, balance_after) VALUES (${member}::uuid, 'earn', 5, 'qa', 0, 5)`)
  await tx.execute(sql`INSERT INTO vip_member_history (member_id, to_tier_id, reason) VALUES (${member}::uuid, ${tier}::uuid, 'qa')`)

  // Matka: market (tenant) > worli session > activity log, and a bet that blocks both the market and the player.
  const market = await id(tx, sql`INSERT INTO matkas (tenant, name, code, timezone, schedule, limits, visibility, settings)
    VALUES (${W}, 'Purge QA market', ${'PQ' + randomUUID().slice(0, 6)}, 'Asia/Kolkata', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb) RETURNING id`)
  const session = await id(tx, sql`INSERT INTO matka_worli_instances (market_id, run_date, side, scheduled_open_at_utc, scheduled_lock_at_utc, scheduled_close_at_utc, total_stake_minor, exposure_total_minor)
    VALUES (${market}::uuid, current_date, 'OPEN', now(), now(), now(), 0, 0) RETURNING id`)
  await tx.execute(sql`INSERT INTO matka_activity_logs (instance_id, actor_id, action) VALUES (${session}::uuid, 'qa', 'open')`)
  await tx.execute(sql`INSERT INTO matka_bets (tenant, whitelabel_id, user_id, matka_id, matka_type, market_name, bid_type, bet_numbers, bet_amount, payout_multiplier)
    VALUES (${W}, ${W}, ${p1.id}, ${market}::uuid, 'worli', 'Purge QA market', 'single', '5', 10, 9)`)
  await tx.execute(sql`INSERT INTO casino_bets (tenant, whitelabel_id, user_id, game_id, vendor_id, vendor_name, stake)
    VALUES (${W}, ${W}, ${p2.id}, ${game.gameId}, ${game.vendorId}, 'Purge QA vendor', 25)`)

  // A staff account with a role of the whitelabel, and its own audit row.
  const role = await id(tx, sql`INSERT INTO roles (tenant, name) VALUES (${W}, 'Purge QA role') RETURNING id`)
  const staff = await f.player('REGULAR')
  await tx.execute(sql`INSERT INTO user_roles (tenant, user_id, role_id) VALUES (${W}, ${staff.id}, ${role})`)
  await tx.execute(sql`INSERT INTO audit_logs (tenant, actor_id, domain, action, resource_type, resource_id) VALUES (${W}, ${String(staff.id)}, 'qa', 'qa', 'user', ${String(p1.id)})`)

  return { W, root, child, p1, p2, staff, campaign, award, tier, member, market, session }
}

type Seed = Awaited<ReturnType<typeof seedWhitelabel>>

/** Rows of one seeded whitelabel in the tables the purge must reach, counted through its own ids where there is no tenant column. */
async function footprint(tx: any, s: Seed): Promise<Record<string, number>> {
  const agents = sql`(SELECT id FROM agents WHERE tenant_id = ${s.W})`
  const n = async (q: any) => Number((await one(tx, q)).n)
  return {
    whitelabels: await n(sql`SELECT count(*)::int n FROM whitelabels WHERE id = ${s.W}`),
    app_configs: await n(sql`SELECT count(*)::int n FROM app_configs WHERE whitelabel_id = ${s.W}`),
    users: await n(sql`SELECT count(*)::int n FROM users WHERE tenant = ${s.W}`),
    wallets: await n(sql`SELECT count(*)::int n FROM wallets WHERE tenant = ${s.W}`),
    ledger_entries: await n(sql`SELECT count(*)::int n FROM ledger_entries WHERE tenant = ${s.W}`),
    agents: await n(sql`SELECT count(*)::int n FROM agents WHERE tenant_id = ${s.W}`),
    agent_credentials: await n(sql`SELECT count(*)::int n FROM agent_credentials WHERE agent_id IN (${s.root.id}::uuid, ${s.child.id}::uuid)`),
    agent_hierarchy_closure: await n(sql`SELECT count(*)::int n FROM agent_hierarchy_closure WHERE descendant_id IN (${s.root.id}::uuid, ${s.child.id}::uuid)`),
    agent_settlements: await n(sql`SELECT count(*)::int n FROM agent_settlements WHERE agent_id = ${s.child.id}::uuid`),
    credit_chip_ledger: await n(sql`SELECT count(*)::int n FROM credit_chip_ledger WHERE tenant_id = ${s.W}`),
    bonus_campaigns: await n(sql`SELECT count(*)::int n FROM bonus_campaigns WHERE id = ${s.campaign}`),
    bonus_awards: await n(sql`SELECT count(*)::int n FROM bonus_awards WHERE id = ${s.award}`),
    bonus_wagering_contributions: await n(sql`SELECT count(*)::int n FROM bonus_wagering_contributions WHERE award_id = ${s.award}`),
    vip_tiers: await n(sql`SELECT count(*)::int n FROM vip_tiers WHERE id = ${s.tier}::uuid`),
    vip_members: await n(sql`SELECT count(*)::int n FROM vip_members WHERE id = ${s.member}::uuid`),
    vip_transactions: await n(sql`SELECT count(*)::int n FROM vip_transactions WHERE member_id = ${s.member}::uuid`),
    vip_member_history: await n(sql`SELECT count(*)::int n FROM vip_member_history WHERE member_id = ${s.member}::uuid`),
    matkas: await n(sql`SELECT count(*)::int n FROM matkas WHERE id = ${s.market}::uuid`),
    matka_worli_instances: await n(sql`SELECT count(*)::int n FROM matka_worli_instances WHERE id = ${s.session}::uuid`),
    matka_activity_logs: await n(sql`SELECT count(*)::int n FROM matka_activity_logs WHERE instance_id = ${s.session}::uuid`),
    matka_bets: await n(sql`SELECT count(*)::int n FROM matka_bets WHERE tenant = ${s.W}`),
    casino_bets: await n(sql`SELECT count(*)::int n FROM casino_bets WHERE tenant = ${s.W}`),
    roles: await n(sql`SELECT count(*)::int n FROM roles WHERE tenant = ${s.W}`),
    user_roles: await n(sql`SELECT count(*)::int n FROM user_roles WHERE tenant = ${s.W}`),
    audit_logs: await n(sql`SELECT count(*)::int n FROM audit_logs WHERE tenant = ${s.W}`),
    agent_children_any: await n(sql`SELECT count(*)::int n FROM agent_hierarchy_closure WHERE ancestor_id IN ${agents}`),
  }
}

/** A transaction in REPEATABLE READ (the purge refuses anything else), rolled back at the end. */
const inSnapshot = (fn: (tx: any) => Promise<void>) => rollback(db, async (tx: any) => {
  await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`)
  await fn(tx)
})

test('purges one whitelabel completely and leaves the other one, the shared catalogue and platform history alone', async () => {
  await inSnapshot(async (tx) => {
    const game = await catalogue(tx)
    const A = await seedWhitelabel(tx, game)
    const B = await seedWhitelabel(tx, game)
    // B's admin had A selected in the panel; the platform's audit trail mentions A as a resource.
    await tx.execute(sql`UPDATE users SET director_selected_whitelabel_id = ${A.W} WHERE id = ${B.staff.id}`)
    await tx.execute(sql`INSERT INTO audit_logs (tenant, actor_id, domain, action, resource_type, resource_id) VALUES ('default', 'qa', 'whitelabels', 'create', 'whitelabel', ${A.W})`)

    const aBefore = await footprint(tx, A)
    const bBefore = await footprint(tx, B)
    for (const [table, rows] of Object.entries(aBefore)) assert.ok(rows > 0, `seed: ${table} has rows of A`)

    const report = await runWhitelabelPurge(queryOf(tx), ` ${A.W} `)

    assert.deepEqual(report.problems, [], 'the runner\'s own checks pass')
    assert.equal(report.tenant, A.W)
    for (const [table, rows] of Object.entries(await footprint(tx, A))) assert.equal(rows, 0, `nothing of A is left in ${table}`)
    assert.deepEqual(await footprint(tx, B), bBefore, 'B is untouched')
    assert.equal(Number((await one(tx, sql`SELECT count(*)::int n FROM casino_games WHERE id = ${game.gameId}`)).n), 1, 'the shared game stays')

    // Children before parents, the whitelabels row last; dependents counted.
    const order = report.steps.map(s => s.table)
    const at = (table: string) => order.indexOf(table)
    assert.equal(order[order.length - 1], 'whitelabels')
    for (const [child, parent] of [['matka_bets', 'users'], ['matka_bets', 'matkas'], ['matka_activity_logs', 'matka_worli_instances'],
      ['matka_worli_instances', 'matkas'], ['bonus_wagering_contributions', 'bonus_awards'], ['bonus_awards', 'users'],
      ['vip_member_history', 'vip_members'], ['vip_member_history', 'vip_tiers'], ['vip_members', 'vip_tiers']]) {
      assert.ok(at(child) >= 0 && at(child) < at(parent), `${child} before ${parent}`)
    }
    const rowsOf = (table: string) => report.steps.find(s => s.table === table)?.rows
    assert.equal(rowsOf('bonus_wagering_contributions'), 1)
    assert.equal(rowsOf('matka_activity_logs'), 1)
    assert.equal(rowsOf('agent_hierarchy_closure'), 3, 'root, child and root>child')
    assert.equal(rowsOf('credit_chip_ledger'), 5)
    assert.equal(rowsOf('users'), 3)
    assert.equal(rowsOf('whitelabels'), 1)
    assert.ok(report.tablesChecked > 100, 'every public table is counted')

    // Cross-tenant references: B's admin keeps its account, loses the selection; platform history stays.
    assert.equal(report.selectionCleared, 1)
    const bAdmin = await one(tx, sql`SELECT director_selected_whitelabel_id AS sel FROM users WHERE id = ${B.staff.id}`)
    assert.equal(bAdmin.sel, null)
    assert.equal(Number((await one(tx, sql`SELECT count(*)::int n FROM audit_logs WHERE tenant = 'default' AND resource_id = ${A.W}`)).n), 1,
      'audit rows of other tenants are never deleted by resource_id')
    assert.match(report.auditLogs, /only by their own tenant column/)
    assert.ok(report.kept.some(k => /audit_logs: 1 rows/.test(k)), report.kept.join('; '))
  })
})

test('a cascade into another whitelabel\'s rows is reported, so the caller rolls back', async () => {
  await inSnapshot(async (tx) => {
    const game = await catalogue(tx)
    const A = await seedWhitelabel(tx, game)
    const B = await seedWhitelabel(tx, game)
    // A notification of B that points at A's agent: notifications.agent_id cascades from agents.
    await tx.execute(sql`INSERT INTO notifications (tenant, whitelabel_id, agent_id, type, category, title, message)
      VALUES (${B.W}, ${B.W}, ${A.root.id}::uuid, 'AGENT', 'general', 'qa', 'qa')`)
    const report = await runWhitelabelPurge(queryOf(tx), A.W)
    assert.ok(report.problems.some(p => /^notifications: rows of other whitelabels changed/.test(p)), report.problems.join('; '))
  })
})

test('refuses to run outside one REPEATABLE READ transaction, an unknown whitelabel and the default tenant', async () => {
  const missing = 'wl-purge-missing-' + randomUUID().slice(0, 8)
  // Autocommit: every statement would be its own transaction, so a dry run could not be rolled back.
  await assert.rejects(runWhitelabelPurge((text, params) => pool.query(text, params as any[]), missing), /inside one transaction/)
  await rollback(db, async (tx: any) => {
    await assert.rejects(runWhitelabelPurge(queryOf(tx), missing), /REPEATABLE READ/)
  })
  await inSnapshot(async (tx) => {
    await assert.rejects(runWhitelabelPurge(queryOf(tx), missing), /not found/)
    await assert.rejects(runWhitelabelPurge(queryOf(tx), 'default'), /default/)
  })
})
