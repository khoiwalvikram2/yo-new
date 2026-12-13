/**
 * purge:whitelabel: which rows belong to a whitelabel (tenant) and the order to delete them in, worked out from the
 * database schema, and the runner that deletes them. CLI: scripts/purgeWhitelabel.ts (dry run by default).
 * Ported from the sibling fork (e57b454f) and adapted to this schema: this repo's dependent tables, a check of
 * every public table (not only the tenant tables), one REPEATABLE READ snapshot, and audit_logs matched only by its
 * own tenant column.
 *
 * assertPurgeableTenant and buildPurgePlan are pure. runWhitelabelPurge has no database import: it is given a query
 * function bound to an open REPEATABLE READ transaction, and it never commits or rolls back; the caller does.
 * Every WHERE clause uses $1 for the whitelabel id.
 */

export type PurgeDependent = { table: string; column: string; parent: string; parentColumn: string }

export type PurgeSchema = {
  /** Columns that hold a whitelabel id (tenant, tenant_id, whitelabel_id). */
  tenantColumns: { table: string; column: string }[]
  /** Foreign keys of the database; onDelete as Postgres names it (CASCADE, NO ACTION, ...). */
  foreignKeys: { child: string; parent: string; onDelete: string }[]
  /** Tables without a tenant column whose rows belong to rows of another table. */
  dependents: PurgeDependent[]
}

export type PurgeStep = { table: string; where: string }

/** Column names that hold a whitelabel id in this schema (checked 2026-12-13). */
export const TENANT_COLUMN_NAMES = ['tenant', 'tenant_id', 'whitelabel_id'] as const

/**
 * Tables with no tenant column whose rows belong to rows of a table that has one (this schema, 2026-12-13). Kept out
 * on purpose, as shared or platform data: casino_api_providers, casino_games, casino_vendors, sports, sports_events,
 * sports_leagues, sports_markets, sports_runners, reporting_snapshot_runs (platform-wide job runs) and
 * matka_workflow_test_marker (the QA copy's marker). audit_logs may never be listed here: its resource_id is shared
 * between kinds of resources, so it is matched only by its own tenant column.
 */
export const WHITELABEL_DEPENDENTS: PurgeDependent[] = [
  // agents (tenant_id). The database cascades these from agents anyway; listed so they are counted and checked.
  { table: 'agent_commission_config', column: 'agent_id', parent: 'agents', parentColumn: 'id' },
  { table: 'agent_credit_alerts', column: 'agent_id', parent: 'agents', parentColumn: 'id' },
  { table: 'agent_hierarchy_closure', column: 'descendant_id', parent: 'agents', parentColumn: 'id' },
  { table: 'agent_hierarchy_closure', column: 'ancestor_id', parent: 'agents', parentColumn: 'id' },
  { table: 'agent_ledger', column: 'agent_id', parent: 'agents', parentColumn: 'id' },
  { table: 'agent_player_credits', column: 'agent_id', parent: 'agents', parentColumn: 'id' },
  { table: 'agent_player_credits', column: 'player_id', parent: 'users', parentColumn: 'id' },
  { table: 'agent_settlements', column: 'agent_id', parent: 'agents', parentColumn: 'id' },
  { table: 'agent_sharing_config', column: 'agent_id', parent: 'agents', parentColumn: 'id' },
  { table: 'agent_wallets', column: 'agent_id', parent: 'agents', parentColumn: 'id' },
  // bonuses: campaigns and game groups have a tenant column, awards and the rest hang off them or off the player.
  { table: 'bonus_awards', column: 'user_id', parent: 'users', parentColumn: 'id' },
  { table: 'bonus_awards', column: 'campaign_id', parent: 'bonus_campaigns', parentColumn: 'id' },
  { table: 'bonus_wagering_contributions', column: 'award_id', parent: 'bonus_awards', parentColumn: 'id' },
  { table: 'bonus_credits', column: 'user_id', parent: 'users', parentColumn: 'id' },
  { table: 'bonus_credits', column: 'campaign_id', parent: 'bonus_campaigns', parentColumn: 'id' },
  { table: 'bonus_codes', column: 'campaign_id', parent: 'bonus_campaigns', parentColumn: 'id' },
  { table: 'bonus_tiers', column: 'campaign_id', parent: 'bonus_campaigns', parentColumn: 'id' },
  { table: 'bonus_group_weights', column: 'bonus_id', parent: 'bonus_campaigns', parentColumn: 'id' },
  { table: 'bonus_group_weights', column: 'group_id', parent: 'game_groups', parentColumn: 'id' },
  { table: 'game_group_members', column: 'group_id', parent: 'game_groups', parentColumn: 'id' },
  // casino: the whitelabel's own categories (tenant_id); the games in them are shared and stay.
  { table: 'casino_category_games', column: 'category_id', parent: 'casino_categories', parentColumn: 'id' },
  // CRM (tenant on books, users and roles)
  { table: 'crm_book_members', column: 'book_id', parent: 'crm_books', parentColumn: 'id' },
  { table: 'crm_book_members', column: 'crm_user_id', parent: 'crm_users', parentColumn: 'id' },
  { table: 'crm_role_permissions', column: 'role_id', parent: 'crm_roles', parentColumn: 'id' },
  { table: 'crm_user_roles', column: 'crm_user_id', parent: 'crm_users', parentColumn: 'id' },
  { table: 'crm_user_roles', column: 'role_id', parent: 'crm_roles', parentColumn: 'id' },
  // matka: worli sessions of the whitelabel's markets, and their activity log (both NO ACTION).
  { table: 'matka_worli_instances', column: 'market_id', parent: 'matkas', parentColumn: 'id' },
  { table: 'matka_activity_logs', column: 'instance_id', parent: 'matka_worli_instances', parentColumn: 'id' },
  // VIP (tenant on tiers and members)
  { table: 'vip_member_history', column: 'member_id', parent: 'vip_members', parentColumn: 'id' },
  { table: 'vip_member_history', column: 'to_tier_id', parent: 'vip_tiers', parentColumn: 'id' },
  { table: 'vip_member_history', column: 'from_tier_id', parent: 'vip_tiers', parentColumn: 'id' },
  { table: 'vip_transactions', column: 'member_id', parent: 'vip_members', parentColumn: 'id' },
  { table: 'vip_tier_benefits', column: 'tier_id', parent: 'vip_tiers', parentColumn: 'id' },
  { table: 'vip_tier_perks', column: 'tier_id', parent: 'vip_tiers', parentColumn: 'id' },
  { table: 'vip_tier_casino_games', column: 'tier_id', parent: 'vip_tiers', parentColumn: 'id' },
]

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/
const BLOCKING = new Set(['NO ACTION', 'RESTRICT'])

const quote = (name: string): string => {
  if (typeof name !== 'string' || !IDENTIFIER.test(name)) throw new Error(`Not a plain identifier: ${JSON.stringify(name)}`)
  return `"${name}"`
}

/** Returns the trimmed id; refuses an empty id and the platform's own tenant. */
export function assertPurgeableTenant(tenant: string): string {
  const id = typeof tenant === 'string' ? tenant.trim() : ''
  if (!id) throw new Error('A whitelabel id is required')
  if (id === 'default') throw new Error('The default tenant is the platform itself and can never be purged')
  return id
}

/**
 * The delete steps, children first, the whitelabels row last. Order: a topological sort on blocking foreign keys
 * (NO ACTION / RESTRICT) between tables of the plan and on the dependent edges; CASCADE, SET NULL and
 * self-references do not constrain it. Throws on a loop, a non-identifier name, a dependent that cannot reach the
 * whitelabel, or a dependent edge on audit_logs.
 */
export function buildPurgePlan(schema: PurgeSchema): PurgeStep[] {
  const tenantColumnsOf = new Map<string, string[]>()
  for (const { table, column } of schema.tenantColumns) {
    quote(table); quote(column)
    if (table === 'whitelabels') continue
    const list = tenantColumnsOf.get(table) ?? []
    if (!list.includes(column)) tenantColumnsOf.set(table, [...list, column])
  }
  const dependentsOf = new Map<string, PurgeDependent[]>()
  for (const dep of schema.dependents) {
    quote(dep.table); quote(dep.column); quote(dep.parent); quote(dep.parentColumn)
    if (dep.table === 'audit_logs') {
      throw new Error('audit_logs rows are matched only by their own tenant column, never through another table (resource_id is shared)')
    }
    dependentsOf.set(dep.table, [...(dependentsOf.get(dep.table) ?? []), dep])
  }

  // WHERE clause selecting a table's rows of the whitelabel.
  const whereCache = new Map<string, string>()
  const whereOf = (table: string, path: string[] = []): string => {
    const cached = whereCache.get(table)
    if (cached) return cached
    if (path.includes(table)) throw new Error(`Dependent tables form a loop: ${[...path, table].join(' > ')}`)
    const parts = (tenantColumnsOf.get(table) ?? []).map(column => `${quote(column)} = $1`)
    for (const dep of dependentsOf.get(table) ?? []) {
      parts.push(`${quote(dep.column)} IN (SELECT ${quote(dep.parentColumn)} FROM ${quote(dep.parent)} WHERE ${whereOf(dep.parent, [...path, table])})`)
    }
    if (parts.length === 0) throw new Error(`No way to select the whitelabel's rows of ${table}`)
    const where = parts.join(' OR ')
    whereCache.set(table, where)
    return where
  }

  const nodes = [...new Set([...tenantColumnsOf.keys(), ...dependentsOf.keys()])].sort()
  const inPlan = new Set(nodes)
  for (const node of nodes) whereOf(node)

  // must[x] = tables whose rows must be deleted before x's (rows that would block x's delete).
  const must = new Map<string, Set<string>>(nodes.map(n => [n, new Set<string>()]))
  for (const fk of schema.foreignKeys) {
    if (fk.child === fk.parent || !BLOCKING.has(String(fk.onDelete).toUpperCase())) continue
    if (inPlan.has(fk.child) && inPlan.has(fk.parent)) must.get(fk.parent)!.add(fk.child)
  }
  for (const dep of schema.dependents) {
    if (dep.table !== dep.parent && inPlan.has(dep.parent)) must.get(dep.parent)!.add(dep.table)
  }

  const order: string[] = []
  const done = new Set<string>()
  while (order.length < nodes.length) {
    const ready = nodes.filter(n => !done.has(n) && [...must.get(n)!].every(m => done.has(m)))
    if (ready.length === 0) {
      const stuck = nodes.filter(n => !done.has(n))
      throw new Error(`Foreign keys form a loop between: ${stuck.join(', ')}`)
    }
    for (const n of ready) { order.push(n); done.add(n) }
  }

  return [...order.map(table => ({ table, where: whereOf(table) })), { table: 'whitelabels', where: '"id" = $1' }]
}

// --- the runner ------------------------------------------------------------------------------------------------------

/** Runs one statement in the caller's open transaction (pg's client.query shape). */
export type PurgeQuery = (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>

export type PurgeReport = {
  tenant: string
  database: string
  whitelabel: { id: string; name: string | null; domain: string | null }
  /** Per plan step: the whitelabel's rows found before anything was deleted, and how many the step itself removed
   *  (fewer when a cascade from an earlier step took the rest). In delete order. */
  steps: { table: string; rows: number; deleted: number }[]
  totalRows: number
  /** Every public table: counted before and after. */
  tablesChecked: number
  /** Dependent edges left out because their table or column is not in this database. */
  skippedDependents: string[]
  /** Admin users of other whitelabels whose panel had this whitelabel selected (cleared, not deleted). */
  selectionCleared: number
  /** How audit_logs was handled, in a sentence. */
  auditLogs: string
  /** Rows of other tenants that name this whitelabel and are kept on purpose (platform history). */
  kept: string[]
  /** Empty when nothing of the whitelabel is left and no other row changed. Otherwise the caller must ROLL BACK. */
  problems: string[]
}

/**
 * Deletes the whitelabel and every row that belongs to it, inside the caller's transaction, then checks the result.
 * The caller must have opened the transaction with REPEATABLE READ (one snapshot for the before/after counts; other
 * sessions' writes do not show up as changes) and must ROLL BACK when report.problems is not empty or this throws.
 */
export async function runWhitelabelPurge(query: PurgeQuery, tenantInput: string): Promise<PurgeReport> {
  const tenant = assertPurgeableTenant(tenantInput)
  const one = async (text: string, params?: unknown[]) => (await query(text, params)).rows[0]

  // Inside one transaction: a dry run is only safe if its ROLLBACK undoes the deletes.
  const xa = await one('SELECT txid_current()::text AS x')
  const xb = await one('SELECT txid_current()::text AS x')
  if (xa?.x !== xb?.x) throw new Error('The purge must run inside one transaction (BEGIN ISOLATION LEVEL REPEATABLE READ): nothing done')
  const isolation = String((await one(`SELECT current_setting('transaction_isolation') AS v`))?.v)
  if (isolation !== 'repeatable read' && isolation !== 'serializable') {
    throw new Error(`The purge needs a REPEATABLE READ transaction (this one is ${isolation}): nothing done`)
  }
  await query(`SET LOCAL lock_timeout = '10s'`)

  const database = String((await one('SELECT current_database() AS n'))?.n)
  const wl = await one('SELECT id, name, domain FROM whitelabels WHERE id = $1', [tenant])
  if (!wl) throw new Error(`Whitelabel '${tenant}' not found: nothing done`)

  // --- the schema ------------------------------------------------------------------------------------------------
  const baseTables: string[] = (await query(
    `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`,
  )).rows.map(r => String(r.t))
  const isBase = new Set(baseTables)
  const columns = (await query(
    `SELECT table_name AS t, column_name AS c, data_type AS type FROM information_schema.columns WHERE table_schema = 'public'`,
  )).rows as { t: string; c: string; type: string }[]
  const hasColumn = new Set(columns.map(r => `${r.t}.${r.c}`))
  const has = (table: string, column: string) => isBase.has(table) && hasColumn.has(`${table}.${column}`)

  const tenantNames = new Set<string>(TENANT_COLUMN_NAMES)
  const tenantColumns = columns
    .filter(r => isBase.has(r.t) && tenantNames.has(r.c) && (r.type === 'text' || r.type === 'character varying'))
    .map(r => ({ table: r.t, column: r.c }))
  const foreignKeys = (await query(
    `SELECT cc.relname AS child, pc.relname AS parent,
            CASE c.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' WHEN 'd' THEN 'SET DEFAULT'
                               WHEN 'r' THEN 'RESTRICT' ELSE 'NO ACTION' END AS "onDelete"
       FROM pg_constraint c
       JOIN pg_class cc ON cc.oid = c.conrelid
       JOIN pg_class pc ON pc.oid = c.confrelid
      WHERE c.contype = 'f' AND cc.relnamespace = 'public'::regnamespace AND pc.relnamespace = 'public'::regnamespace`,
  )).rows as PurgeSchema['foreignKeys']
  const skippedDependents: string[] = []
  const dependents = WHITELABEL_DEPENDENTS.filter(d => {
    const ok = has(d.table, d.column) && has(d.parent, d.parentColumn)
    if (!ok) skippedDependents.push(`${d.table}.${d.column} -> ${d.parent}.${d.parentColumn}`)
    return ok
  })

  const plan = buildPurgePlan({ tenantColumns, foreignKeys, dependents })
  const whereByTable = new Map(plan.map(s => [s.table, s.where]))

  // Rows of the whitelabel and of everyone else, for every public table, in this transaction's snapshot.
  const count = async (table: string): Promise<{ mine: number; others: number }> => {
    const where = whereByTable.get(table)
    const r = where
      ? await one(`SELECT count(*) FILTER (WHERE COALESCE((${where}), false))::int AS mine,
                          count(*) FILTER (WHERE NOT COALESCE((${where}), false))::int AS others FROM ${quote(table)}`, [tenant])
      : await one(`SELECT 0 AS mine, count(*)::int AS others FROM ${quote(table)}`)
    return { mine: Number(r?.mine ?? 0), others: Number(r?.others ?? 0) }
  }
  const before = new Map<string, { mine: number; others: number }>()
  for (const table of baseTables) before.set(table, await count(table))

  // --- the delete ------------------------------------------------------------------------------------------------
  // Admin users of other whitelabels that had this one selected in the panel: cleared, the users stay.
  let selectionCleared = 0
  if (has('users', 'director_selected_whitelabel_id') && has('users', 'tenant')) {
    selectionCleared = (await query(
      `UPDATE users SET director_selected_whitelabel_id = NULL WHERE director_selected_whitelabel_id = $1 AND tenant IS DISTINCT FROM $1`,
      [tenant],
    )).rowCount ?? 0
  }
  const steps: PurgeReport['steps'] = []
  for (const step of plan) {
    const r = await query(`DELETE FROM ${quote(step.table)} WHERE ${step.where}`, [tenant])
    steps.push({ table: step.table, rows: before.get(step.table)?.mine ?? 0, deleted: r.rowCount ?? 0 })
  }

  // --- the checks: nothing of the whitelabel left, nothing of anyone else gone ------------------------------------------
  const problems: string[] = []
  for (const table of baseTables) {
    const after = await count(table)
    const was = before.get(table)!
    if (after.mine > 0) problems.push(`${table}: ${after.mine} rows of ${tenant} still there`)
    if (after.others !== was.others) {
      problems.push(whereByTable.has(table)
        ? `${table}: rows of other whitelabels changed from ${was.others} to ${after.others}`
        : `${table} (not in the plan): rows changed from ${was.others} to ${after.others}`)
    }
  }

  // --- what is kept on purpose ------------------------------------------------------------------------------------
  const kept: string[] = []
  if (has('agent_credit_ledger', 'tenant_id') && has('agent_credit_ledger', 'from_entity_id') && has('agent_credit_ledger', 'to_entity_id')) {
    const r = await one(
      `SELECT count(*)::int AS n FROM agent_credit_ledger WHERE tenant_id IS DISTINCT FROM $1
          AND ((from_entity_type::text = 'whitelabel' AND from_entity_id = $1) OR (to_entity_type::text = 'whitelabel' AND to_entity_id = $1))`,
      [tenant])
    if (Number(r?.n)) kept.push(`agent_credit_ledger: ${r.n} rows of other tenants that name ${tenant} (platform credit history)`)
  }
  if (has('credit_chip_ledger', 'tenant_id') && has('credit_chip_ledger', 'counterparty_id')) {
    const r = await one(
      `SELECT count(*)::int AS n FROM credit_chip_ledger WHERE tenant_id IS DISTINCT FROM $1
          AND ((account_type::text = 'whitelabel' AND account_id = $1) OR (counterparty_type::text = 'whitelabel' AND counterparty_id = $1))`,
      [tenant])
    if (Number(r?.n)) kept.push(`credit_chip_ledger: ${r.n} rows of other tenants that name ${tenant}`)
  }
  let auditLogs: string
  const auditWhere = whereByTable.get('audit_logs')
  if (auditWhere) {
    const deleted = steps.find(s => s.table === 'audit_logs')?.rows ?? 0
    auditLogs = `audit_logs: ${deleted} rows deleted, matched only by their own tenant column (${auditWhere}); rows of other tenants stay`
    if (has('audit_logs', 'resource_id')) {
      const r = await one(`SELECT count(*)::int AS n FROM audit_logs WHERE resource_id = $1`, [tenant])
      if (Number(r?.n)) kept.push(`audit_logs: ${r.n} rows of other tenants whose resource_id is ${tenant} (never deleted by resource_id)`)
    }
  } else {
    auditLogs = isBase.has('audit_logs')
      ? 'audit_logs: has no tenant column, left alone (rows are never matched by resource_id)'
      : 'audit_logs: no such table'
  }

  return {
    tenant,
    database,
    whitelabel: { id: String(wl.id), name: wl.name ?? null, domain: wl.domain ?? null },
    steps,
    totalRows: steps.reduce((n, s) => n + s.rows, 0),
    tablesChecked: baseTables.length,
    skippedDependents,
    selectionCleared,
    auditLogs,
    kept,
    problems,
  }
}
