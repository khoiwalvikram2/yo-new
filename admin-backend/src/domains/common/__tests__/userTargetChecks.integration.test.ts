/**
 * The target-account checks, the platform-only mutations and the whitelabel money figures, through the real
 * resolvers on the isolated Matka QA database (tmp/domain-visibility-integration-fixtures.ts; never the main
 * database). Every test runs inside a transaction that is rolled back.
 *
 * What each covers (security-port §3, §5, §6, ported to this codebase):
 *   - a whitelabel's staff acting on another tenant's account is answered "User not found" and changes nothing;
 *   - a staff account is out of reach of player permissions, and of a player action altogether;
 *   - the platform Super Admin is out of reach of the `default` tenant's own staff;
 *   - an agent acts only on the players of its own subtree;
 *   - a brand's credit line, the platform's settlements with it and the flat role API are the platform's;
 *   - the Super Admin role cannot be edited by `default`-tenant staff;
 *   - before sign-in, whitelabelCurrent carries the branding and none of the money.
 *
 *   node --env-file=admin-backend/.env <scratchpad>/qa-run.mjs --fixture src/domains/common/__tests__/userTargetChecks.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { usersMutationResolvers: users } = await import('../../users/resolvers/mutations.js')
const { playersMutationResolvers: players } = await import('../../players/resolvers/mutations.js')
const { rbacMutationResolvers: rbac } = await import('../../rbac/resolvers/mutations.js')
const { commonResolvers } = await import('../resolvers/index.js')
const { deriveAgentPermissions } = await import('../../agents/services/AgentPermissionsService.js')
test.before(() => guard(pool))
test.after(async () => {
  const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js')
  await closeRedisEmitter().catch(() => {})
  await pool.end()
})
test.afterEach(() => mock.restoreAll())

const ACTOR = '914301'
const ctxOf = (tenant: string, permissions: unknown[], roles: string[] = []) => ({
  user: { sub: ACTOR, type: 'admin', roles },
  tenant,
  whitelabel: { id: tenant },
  permissions,
  request: { headers: {} },
})
const PLAYER_STAFF = [
  { domain: 'players.profile', actions: ['update'] },
  { domain: 'players.sessions', actions: ['delete'] },
]
const STAFF_MANAGER = [...PLAYER_STAFF, { domain: 'security.support-admins', actions: ['update'] }]
const PLATFORM = [{ domain: 'all', actions: ['*'] }]

/** A staff account: a users row holding a role in its tenant, and no wallet. */
async function staff(tx: any, tenant: string, roleName: string) {
  const [user] = await tx.insert(t.users).values({ tenant, name: 'vfyport staff', email: `vfyport-${randomUUID().slice(0, 8)}@example.invalid`, passwordHash: 'not-a-real-login', status: 'active' }).returning()
  const [role] = await tx.insert(t.roles).values({ tenant, name: roleName }).returning()
  await tx.insert(t.userRoles).values({ tenant, userId: user.id, roleId: role.id })
  return { user, role }
}
const statusOf = async (tx: any, id: number) => (await tx.select({ status: t.users.status }).from(t.users).where(eq(t.users.id, id)))[0]?.status

test("a whitelabel admin's setUserStatus on another tenant's user is answered User not found, and changes nothing", async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const a = await fixture(tx)
    const b = await fixture(tx)
    const theirs = await b.player()
    const wlAdmin = ctxOf(a.tenant, STAFF_MANAGER, ['Whitelabel Admin'])
    await assert.rejects(users.setUserStatus(null, { id: String(theirs.id), status: 'SUSPENDED' }, wlAdmin), { message: 'User not found' })
    await assert.rejects(users.forceLogoutUser(null, { id: String(theirs.id) }, wlAdmin), { message: 'User not found' })
    await assert.rejects(players.suspendPlayer(null, { playerId: String(theirs.id) }, wlAdmin), { message: 'User not found' })
    assert.equal(await statusOf(tx, theirs.id), 'active')
    // Its own player is still served.
    const own = await a.player()
    const out = await users.setUserStatus(null, { id: String(own.id), status: 'SUSPENDED' }, wlAdmin)
    assert.equal(out.success, true)
    assert.equal(await statusOf(tx, own.id), 'suspended')
  })
})

test('a staff account is out of reach of player permissions, and of any player action', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const a = await fixture(tx)
    const { user: desk } = await staff(tx, a.tenant, 'vfyport Deposit Staff')
    const playerStaff = ctxOf(a.tenant, PLAYER_STAFF)
    const refused = (action: string) => ({ message: `Forbidden: insufficient permissions to ${action} this user` })

    await assert.rejects(users.setUserStatus(null, { id: String(desk.id), status: 'SUSPENDED' }, playerStaff), refused('change the status of'))
    await assert.rejects(users.forceLogoutUser(null, { id: String(desk.id) }, playerStaff), refused('log out'))
    await assert.rejects(users.setRequirePasswordReset(null, { id: String(desk.id), require: true }, playerStaff), refused('require a password reset for'))
    await assert.rejects(users.updatePlayerRemark(null, { userId: String(desk.id), remark: 'x' }, playerStaff), refused('update the remark of'))
    await assert.rejects(players.suspendPlayer(null, { playerId: String(desk.id) }, playerStaff), refused('suspend'))
    assert.equal(await statusOf(tx, desk.id), 'active')

    // Support Admins (security.support-admins:update) still manages the account, but never through a player action.
    const manager = ctxOf(a.tenant, STAFF_MANAGER, ['Whitelabel Admin'])
    assert.equal((await users.setUserStatus(null, { id: String(desk.id), status: 'INACTIVE' }, manager)).success, true)
    assert.equal(await statusOf(tx, desk.id), 'inactive')
    await assert.rejects(users.updatePlayerRemark(null, { userId: String(desk.id), remark: 'x' }, manager), refused('update the remark of'))
    await assert.rejects(players.blockPlayer(null, { playerId: String(desk.id) }, manager), refused('block'))

    // The IP allowlist is an account action too: it can lock an account out.
    const allowlister = ctxOf(a.tenant, [{ domain: 'security.ip-allowlist', actions: ['create'] }])
    const ip = await rbac.addIpToAllowlist(null, { userId: String(desk.id), cidr: '203.0.113.0/24' }, allowlister)
    assert.equal(ip.success, false)
    assert.equal(ip.message, 'Forbidden: insufficient permissions to change the IP allowlist of this user')
  })
})

test('the platform Super Admin is out of reach of the default tenant’s own staff', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const { user: ownerAccount, role: ownerRole } = await staff(tx, 'default', `vfyport Super Admin ${randomUUID().slice(0, 8)}`)
    const platformSupport = ctxOf('default', [...STAFF_MANAGER, { domain: 'security.ip-allowlist', actions: ['create'] }, { domain: 'security.roles', actions: ['update', 'delete'] }])
    const refused = (action: string) => ({ message: `Forbidden: insufficient permissions to ${action} this user` })
    await assert.rejects(users.setUserStatus(null, { id: String(ownerAccount.id), status: 'SUSPENDED' }, platformSupport), refused('change the status of'))
    await assert.rejects(users.forceLogoutUser(null, { id: String(ownerAccount.id) }, platformSupport), refused('log out'))
    const ip = await rbac.addIpToAllowlist(null, { userId: String(ownerAccount.id), cidr: '203.0.113.0/24' }, platformSupport)
    assert.equal(ip.success, false)
    assert.equal(await statusOf(tx, ownerAccount.id), 'active')

    // Nor may that staff rename, re-permission or delete the Super Admin role itself.
    for (const [name, args] of [
      ['updateRBACRole', { input: { id: String(ownerRole.id), name: 'vfyport demoted' } }],
      ['setRBACRolePermissions', { roleId: String(ownerRole.id), permissions: [] }],
      ['deleteRBACRole', { id: String(ownerRole.id) }],
    ] as const) {
      const out = await (rbac as any)[name](null, args, platformSupport)
      assert.equal(out.success, false, `${name} changed the Super Admin role`)
      assert.match(out.message, /platform administrator role/, name)
    }
    const [still] = await tx.select({ name: t.roles.name }).from(t.roles).where(eq(t.roles.id, ownerRole.id))
    assert.equal(still?.name, ownerRole.name)

    // The platform itself still may.
    const platform = ctxOf('default', PLATFORM)
    assert.equal((await users.forceLogoutUser(null, { id: String(ownerAccount.id) }, platform)).success, true)
    const renamed = await rbac.updateRBACRole(null, { input: { id: String(ownerRole.id), name: `${ownerRole.name} 2` } }, platform)
    assert.equal(renamed.success, true, renamed.message)
  })
})

test('an agent acts only on the players of its own subtree', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const a = await fixture(tx)
    const mine = await a.agent('CREDIT')
    const other = await a.agent('CREDIT')
    const ownPlayer = await a.player('AGENT_CREDIT', mine)
    const outsider = await a.player('AGENT_CREDIT', other)
    const agentCtx = {
      user: { type: 'agent', agentId: mine.id, sub: mine.id, isReadOnly: false, agentSchemeType: 'CREDIT' },
      tenant: a.tenant,
      whitelabel: { id: a.tenant },
      permissions: deriveAgentPermissions(['sports', 'casino', 'matka'] as any, 'CREDIT'),
      request: { headers: {} },
    }
    await assert.rejects(users.setUserStatus(null, { id: String(outsider.id), status: 'SUSPENDED' }, agentCtx), /^Error: Unauthorized: You do not have permission to change the status of this player$/)
    await assert.rejects(players.suspendPlayer(null, { playerId: String(outsider.id) }, agentCtx), { message: 'Unauthorized: You do not have permission to suspend this player' })
    await assert.rejects(users.forceLogoutUser(null, { id: String(outsider.id) }, agentCtx), /Unauthorized: You do not have permission/)
    assert.equal(await statusOf(tx, outsider.id), 'active')
    assert.equal((await users.setUserStatus(null, { id: String(ownPlayer.id), status: 'SUSPENDED' }, agentCtx)).success, true)
    assert.equal(await statusOf(tx, ownPlayer.id), 'suspended')
  })
})

test("a brand's credit line, the platform's settlements and the flat role API are the platform's", async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const a = await fixture(tx)
    // assert.rejects tests a RegExp against String(error), so the name leads.
    const platformOnly = /^Error: Forbidden: only the platform Super Admin can /
    // grandwinn's "Reports Viewer" holds settlements.credit:create; every Whitelabel Admin holds finance:write.
    const brandStaff = ctxOf(a.tenant, [
      { domain: 'settlements.credit', actions: ['create'] },
      { domain: 'finance', actions: ['read', 'write'] },
      { domain: 'roles', actions: ['read', 'write', 'assign'] },
      { domain: 'security.roles', actions: ['create', 'assign'] },
    ], ['Whitelabel Admin'])
    const [before] = await tx.select({ creditLimit: t.whitelabels.creditLimit }).from(t.whitelabels).where(eq(t.whitelabels.id, a.tenant))

    await assert.rejects(commonResolvers.Mutation.adjustWhitelabelCredit(null, { input: { whitelabelId: a.tenant, creditLimit: 999_999_999, reason: 'vfyport' } }, brandStaff), platformOnly)
    await assert.rejects(commonResolvers.Mutation.generateSettlement(null, { input: { start: '2026-12-01', end: '2026-12-02', sharePercent: 1, notes: 'vfyport' } }, brandStaff), platformOnly)
    await assert.rejects(commonResolvers.Mutation.markSettlementSettled(null, { id: '1' }, brandStaff), platformOnly)
    const player = await a.player()
    await assert.rejects(users.upsertRole(null, { input: { name: 'vfyport flat', permissions: [{ domain: 'players.profile', actions: ['update'] }] } }, brandStaff), platformOnly)
    await assert.rejects(users.assignRole(null, { userId: String(player.id), role: 'Whitelabel Admin' }, brandStaff), platformOnly)
    await assert.rejects(users.removeRole(null, { userId: String(player.id), role: 'Whitelabel Admin' }, brandStaff), platformOnly)

    const [after] = await tx.select({ creditLimit: t.whitelabels.creditLimit }).from(t.whitelabels).where(eq(t.whitelabels.id, a.tenant))
    assert.equal(after.creditLimit, before.creditLimit)
    assert.equal((await tx.select().from(t.settlements).where(eq(t.settlements.tenant, a.tenant))).length, 0)

    // The platform still sets the line.
    const set = await commonResolvers.Mutation.adjustWhitelabelCredit(null, { input: { whitelabelId: a.tenant, creditLimit: 250_000, reason: 'vfyport' } }, ctxOf('default', PLATFORM))
    assert.equal(set.success, true, set.message)
  })
})

test('before sign-in, whitelabelCurrent carries the branding and none of the money', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const a = await fixture(tx)
    await tx.update(t.whitelabels).set({ settlementBalance: '1234.5', settlementBalanceSports: '1000', settlementBalanceCasino: '200', settlementBalanceMatka: '34.5' }).where(eq(t.whitelabels.id, a.tenant))
    const MONEY = ['creditLimit', 'creditUsed', 'creditAvailable', 'creditAlertThreshold', 'sharingRates', 'settlementBalance', 'settlementBalanceSports', 'settlementBalanceCasino', 'settlementBalanceMatka'] as const
    const W = commonResolvers.Whitelabel as Record<string, (root: unknown, args: unknown, ctx: unknown) => unknown>
    const read = async (ctx: any) => {
      const row: any = await commonResolvers.Query.whitelabelCurrent(null, {}, ctx)
      const money: Record<string, unknown> = {}
      for (const f of MONEY) money[f] = await W[f](row, {}, ctx)
      return { row, money }
    }

    const anonymous = { request: { headers: { 'x-whitelabel-id': a.tenant } } }
    const { row, money } = await read(anonymous)
    assert.equal(row.id, a.tenant)
    assert.equal(row.name, 'Isolated visibility QA', 'the login page lost its brand name')
    for (const f of MONEY) assert.equal(money[f], null, `an anonymous caller read ${f}`)

    // Not vacuous: the brand's own staff, with the permission, sees them.
    const own = { ...ctxOf(a.tenant, [{ domain: 'credit.management', actions: ['view'] }, { domain: 'agents.sharing', actions: ['view'] }]), request: { headers: { 'x-whitelabel-id': a.tenant } } }
    const seen = (await read(own)).money
    assert.notEqual(seen.creditLimit, null)
    assert.equal(Number(seen.settlementBalance), 1234.5)
    assert.ok(Array.isArray(seen.sharingRates))
  })
})
