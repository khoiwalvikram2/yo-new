/**
 * The pure part of purge:whitelabel (scripts/purgeWhitelabel.ts): which rows belong to a whitelabel and the order
 * to delete them in. Ported from the sibling fork's e57b454f and adapted to this schema (see whitelabelPurgePlan.ts).
 * Run (from admin-backend): node --test --import tsx src/domains/common/__tests__/whitelabelPurgePlan.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assertPurgeableTenant,
  buildPurgePlan,
  TENANT_COLUMN_NAMES,
  WHITELABEL_DEPENDENTS,
  type PurgeSchema,
} from '../whitelabelPurgePlan.js'

const schema = (over: Partial<PurgeSchema> = {}): PurgeSchema => ({
  tenantColumns: [],
  foreignKeys: [],
  dependents: [],
  ...over,
})

/** Table order, without the final whitelabels step (checked on its own). */
const tables = (plan: ReturnType<typeof buildPurgePlan>) => plan.map(step => step.table).filter(t => t !== 'whitelabels')
const before = (order: string[], child: string, parent: string) =>
  assert.ok(order.indexOf(child) >= 0 && order.indexOf(child) < order.indexOf(parent), `${child} before ${parent}: ${order.join(' > ')}`)

test('the default tenant can never be purged', () => {
  assert.throws(() => assertPurgeableTenant('default'), /default/)
  assert.throws(() => assertPurgeableTenant('  default '), /default/)
})

test('an empty or blank tenant id is refused', () => {
  assert.throws(() => assertPurgeableTenant(''), /required/)
  assert.throws(() => assertPurgeableTenant('   '), /required/)
  assert.throws(() => assertPurgeableTenant(undefined as unknown as string), /required/)
})

test('a whitelabel tenant id is accepted and trimmed', () => {
  assert.equal(assertPurgeableTenant(' apnacasino-com '), 'apnacasino-com')
})

test('every table with a tenant column gets a delete step matching any of its tenant columns', () => {
  const plan = buildPurgePlan(schema({
    tenantColumns: [
      { table: 'notifications', column: 'tenant' },
      { table: 'notifications', column: 'whitelabel_id' },
      { table: 'agents', column: 'tenant_id' },
    ],
  }))
  assert.equal(plan.find(step => step.table === 'notifications')?.where, '"tenant" = $1 OR "whitelabel_id" = $1')
  assert.equal(plan.find(step => step.table === 'agents')?.where, '"tenant_id" = $1')
})

test('a table that blocks deletes of its parent is emptied before the parent', () => {
  const plan = buildPurgePlan(schema({
    tenantColumns: [
      { table: 'users', column: 'tenant' },
      { table: 'matka_bets', column: 'tenant' },
      { table: 'matkas', column: 'tenant' },
      { table: 'wallets', column: 'tenant' },
    ],
    foreignKeys: [
      { child: 'matka_bets', parent: 'users', onDelete: 'NO ACTION' },
      { child: 'matka_bets', parent: 'matkas', onDelete: 'restrict' },
    ],
  }))
  before(tables(plan), 'matka_bets', 'users')
  before(tables(plan), 'matka_bets', 'matkas')
})

test('cascading, set-null and self-referencing foreign keys do not constrain the order', () => {
  const plan = buildPurgePlan(schema({
    tenantColumns: [{ table: 'agents', column: 'tenant_id' }, { table: 'agent_credentials', column: 'tenant_id' }],
    foreignKeys: [
      { child: 'agent_credentials', parent: 'agents', onDelete: 'CASCADE' },
      { child: 'agents', parent: 'agent_credentials', onDelete: 'SET NULL' },
      { child: 'agents', parent: 'agents', onDelete: 'NO ACTION' },
    ],
  }))
  assert.deepEqual(new Set(tables(plan)), new Set(['agents', 'agent_credentials']))
})

test('foreign keys to tables outside the plan are ignored', () => {
  const plan = buildPurgePlan(schema({
    tenantColumns: [{ table: 'casino_bets', column: 'tenant' }],
    foreignKeys: [{ child: 'casino_bets', parent: 'casino_games', onDelete: 'NO ACTION' }],
  }))
  assert.deepEqual(tables(plan), ['casino_bets'])
})

test('a table without a tenant column is deleted through the tenant rows it belongs to, before them', () => {
  const plan = buildPurgePlan(schema({
    tenantColumns: [{ table: 'vip_members', column: 'tenant' }],
    dependents: [{ table: 'vip_transactions', column: 'member_id', parent: 'vip_members', parentColumn: 'id' }],
  }))
  assert.equal(plan.find(s => s.table === 'vip_transactions')?.where, '"member_id" IN (SELECT "id" FROM "vip_members" WHERE "tenant" = $1)')
  before(tables(plan), 'vip_transactions', 'vip_members')
})

test('a dependent of a dependent is reached through both and deleted first', () => {
  const plan = buildPurgePlan(schema({
    tenantColumns: [{ table: 'matkas', column: 'tenant' }],
    dependents: [
      { table: 'matka_activity_logs', column: 'instance_id', parent: 'matka_worli_instances', parentColumn: 'id' },
      { table: 'matka_worli_instances', column: 'market_id', parent: 'matkas', parentColumn: 'id' },
    ],
  }))
  assert.deepEqual(tables(plan), ['matka_activity_logs', 'matka_worli_instances', 'matkas'])
  assert.equal(
    plan[0].where,
    '"instance_id" IN (SELECT "id" FROM "matka_worli_instances" WHERE "market_id" IN (SELECT "id" FROM "matkas" WHERE "tenant" = $1))',
  )
})

test('a dependent that hangs off two tenant tables matches rows of either', () => {
  const plan = buildPurgePlan(schema({
    tenantColumns: [{ table: 'users', column: 'tenant' }, { table: 'bonus_campaigns', column: 'tenant' }],
    dependents: [
      { table: 'bonus_awards', column: 'user_id', parent: 'users', parentColumn: 'id' },
      { table: 'bonus_awards', column: 'campaign_id', parent: 'bonus_campaigns', parentColumn: 'id' },
    ],
  }))
  assert.equal(
    plan.find(s => s.table === 'bonus_awards')?.where,
    '"user_id" IN (SELECT "id" FROM "users" WHERE "tenant" = $1) OR "campaign_id" IN (SELECT "id" FROM "bonus_campaigns" WHERE "tenant" = $1)',
  )
  before(tables(plan), 'bonus_awards', 'users')
  before(tables(plan), 'bonus_awards', 'bonus_campaigns')
})

test('a dependent whose parent has no way to reach the whitelabel is refused', () => {
  assert.throws(() => buildPurgePlan(schema({
    tenantColumns: [{ table: 'users', column: 'tenant' }],
    dependents: [{ table: 'casino_category_games', column: 'category_id', parent: 'casino_categories', parentColumn: 'id' }],
  })), /No way to select/)
})

test('the whitelabel row itself is deleted last, and a whitelabels tenant column is not a step of its own', () => {
  const plan = buildPurgePlan(schema({
    tenantColumns: [{ table: 'users', column: 'tenant' }, { table: 'roles', column: 'tenant' }, { table: 'whitelabels', column: 'tenant_id' }],
  }))
  assert.deepEqual(plan[plan.length - 1], { table: 'whitelabels', where: '"id" = $1' })
  assert.equal(plan.filter(s => s.table === 'whitelabels').length, 1)
})

test('blocking foreign keys that form a loop are refused instead of guessed', () => {
  assert.throws(() => buildPurgePlan(schema({
    tenantColumns: [{ table: 'a', column: 'tenant' }, { table: 'b', column: 'tenant' }],
    foreignKeys: [
      { child: 'a', parent: 'b', onDelete: 'NO ACTION' },
      { child: 'b', parent: 'a', onDelete: 'RESTRICT' },
    ],
  })), /loop/)
})

test('dependents that form a loop are refused', () => {
  assert.throws(() => buildPurgePlan(schema({
    tenantColumns: [{ table: 'users', column: 'tenant' }],
    dependents: [
      { table: 'a', column: 'b_id', parent: 'b', parentColumn: 'id' },
      { table: 'b', column: 'a_id', parent: 'a', parentColumn: 'id' },
    ],
  })), /loop/)
})

test('table and column names that are not plain identifiers are refused', () => {
  assert.throws(() => buildPurgePlan(schema({ tenantColumns: [{ table: 'users; drop table x', column: 'tenant' }] })), /identifier/)
  assert.throws(() => buildPurgePlan(schema({ tenantColumns: [{ table: 'users', column: 'tenant"--' }] })), /identifier/)
  assert.throws(() => buildPurgePlan(schema({ tenantColumns: [{ table: 'Users', column: 'tenant' }] })), /identifier/)
  assert.throws(() => buildPurgePlan(schema({
    tenantColumns: [{ table: 'users', column: 'tenant' }],
    dependents: [{ table: 'bonus_awards', column: 'user_id) OR (1=1', parent: 'users', parentColumn: 'id' }],
  })), /identifier/)
})

test('audit_logs is matched only by its own tenant column, never through resource_id or another dependent edge', () => {
  assert.throws(() => buildPurgePlan(schema({
    tenantColumns: [{ table: 'users', column: 'tenant' }],
    dependents: [{ table: 'audit_logs', column: 'resource_id', parent: 'users', parentColumn: 'id' }],
  })), /audit_logs/)
  const plan = buildPurgePlan(schema({ tenantColumns: [{ table: 'audit_logs', column: 'tenant' }] }))
  assert.equal(plan.find(s => s.table === 'audit_logs')?.where, '"tenant" = $1')
})

test('the tenant column names this repo uses', () => {
  assert.deepEqual([...TENANT_COLUMN_NAMES].sort(), ['tenant', 'tenant_id', 'whitelabel_id'])
})

test("this repo's dependent list builds a plan with every dependent before the rows it hangs off", () => {
  const parents = [...new Set(WHITELABEL_DEPENDENTS.map(d => d.parent))]
  const dependentTables = new Set(WHITELABEL_DEPENDENTS.map(d => d.table))
  // Every parent that is not itself a dependent has a tenant column in this schema.
  const tenantColumns = parents.filter(p => !dependentTables.has(p))
    .map(table => ({ table, column: table === 'agents' || table === 'casino_categories' ? 'tenant_id' : 'tenant' }))
  const plan = buildPurgePlan(schema({ tenantColumns, dependents: WHITELABEL_DEPENDENTS }))
  const order = tables(plan)
  for (const dep of WHITELABEL_DEPENDENTS) before(order, dep.table, dep.parent)
  assert.ok(!WHITELABEL_DEPENDENTS.some(d => d.table === 'audit_logs'))
  before(order, 'bonus_wagering_contributions', 'bonus_awards')
  before(order, 'matka_activity_logs', 'matka_worli_instances')
  assert.match(plan.find(s => s.table === 'agent_hierarchy_closure')!.where, /"descendant_id" IN .* OR "ancestor_id" IN /)
})
