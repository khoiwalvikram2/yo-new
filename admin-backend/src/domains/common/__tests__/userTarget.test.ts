/**
 * Who an admin-panel caller may act on (domains/common/userTarget.ts), and who holds platform standing
 * (domains/common/platformAdmin.ts).
 *
 * The decision is pure and tested exhaustively here. assertCanActOnUser is tested with the account reader replaced
 * and the pg pool a tripwire, so no test reaches the database; the QA-database run is
 * userTargetChecks.integration.test.ts.
 *
 *   node --env-file-if-exists=.env --test --import tsx src/domains/common/__tests__/userTarget.test.ts
 */
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { pool } from '@src/db/client.js'
import { PlayerAuthService } from '@src/domains/players/services/PlayerAuthService.js'
import { deriveAgentPermissions } from '@src/domains/agents/services/AgentPermissionsService.js'
import {
  assertCanActOnUser,
  callerFromContext,
  decideUserTarget,
  UserTargetReader,
  type TargetAccount,
  type TargetCaller,
} from '../userTarget.js'
import { isPlatformAdmin, requirePlatformAdmin } from '../platformAdmin.js'

const WL = 'grandwinn-com'
const platform: TargetCaller = { kind: 'admin', platformAdmin: true, tenant: 'default', mayManageStaff: true }
const wlAdmin: TargetCaller = { kind: 'admin', platformAdmin: false, tenant: WL, mayManageStaff: true }
const financeStaff: TargetCaller = { kind: 'admin', platformAdmin: false, tenant: WL, mayManageStaff: false }
const platformSupport: TargetCaller = { kind: 'admin', platformAdmin: false, tenant: 'default', mayManageStaff: true }
const agent: TargetCaller = { kind: 'agent', platformAdmin: false, tenant: WL, mayManageStaff: false }

const account = (over: Partial<TargetAccount> = {}): TargetAccount => ({
  tenant: WL,
  roles: [],
  platformAccount: false,
  inCallerDownline: false,
  ...over,
})
const owner = account({ tenant: 'default', roles: ['Super Admin'], platformAccount: true })

describe('decideUserTarget', () => {
  it('an account that does not exist is not found, for everyone', () => {
    for (const caller of [platform, wlAdmin, agent]) {
      assert.deepEqual(decideUserTarget(caller, null, 'player'), { ok: false, reason: 'not_found' })
    }
  })

  it('tenant staff act on a player of their own tenant', () => {
    for (const scope of ['player', 'account'] as const) {
      assert.deepEqual(decideUserTarget(financeStaff, account(), scope), { ok: true })
    }
  })

  it("another tenant's account is refused as other_tenant, whatever the caller may do in its own", () => {
    for (const scope of ['player', 'account'] as const) {
      assert.deepEqual(decideUserTarget(wlAdmin, account({ tenant: 'kondareddi-com' }), scope), { ok: false, reason: 'other_tenant' })
      assert.deepEqual(decideUserTarget(wlAdmin, account({ tenant: 'kondareddi-com', roles: ['Whitelabel Admin'] }), scope), { ok: false, reason: 'other_tenant' })
    }
    // The platform Super Admin's own row lives in `default`: to a whitelabel it does not exist.
    assert.deepEqual(decideUserTarget(wlAdmin, owner, 'account'), { ok: false, reason: 'other_tenant' })
  })

  it('staff of the default tenant cannot touch the platform Super Admin, even holding staff management', () => {
    for (const scope of ['player', 'account'] as const) {
      assert.deepEqual(decideUserTarget(platformSupport, owner, scope), { ok: false, reason: 'platform_admin' })
      assert.deepEqual(
        decideUserTarget(platformSupport, account({ tenant: 'default', roles: ['Platform Ops'], platformAccount: true }), scope),
        { ok: false, reason: 'platform_admin' },
        'a default-tenant holder of all:* is a platform account whatever its role is called'
      )
    }
  })

  it('the platform Super Admin may act on anyone, in any tenant', () => {
    for (const target of [account(), account({ tenant: 'kondareddi-com' }), account({ roles: ['Whitelabel Admin'] }), owner]) {
      for (const scope of ['player', 'account'] as const) assert.deepEqual(decideUserTarget(platform, target, scope), { ok: true })
    }
  })

  it('a staff account is never the subject of a player action, not even for a staff manager', () => {
    for (const caller of [wlAdmin, financeStaff]) {
      assert.deepEqual(decideUserTarget(caller, account({ roles: ['Deposit Staff'] }), 'player'), { ok: false, reason: 'staff_account' })
      assert.deepEqual(decideUserTarget(caller, account({ roles: ['Whitelabel Admin'] }), 'player'), { ok: false, reason: 'staff_account' })
    }
  })

  it('an account action on staff needs security.support-admins:update', () => {
    assert.deepEqual(decideUserTarget(financeStaff, account({ roles: ['Deposit Staff'] }), 'account'), { ok: false, reason: 'staff_account' })
    assert.deepEqual(decideUserTarget(wlAdmin, account({ roles: ['Deposit Staff'] }), 'account'), { ok: true })
  })

  it("a Super-Admin-like role inside a whitelabel is that whitelabel's staff, not the platform", () => {
    const lookAlike = account({ roles: ['Super Admin'] })
    assert.deepEqual(decideUserTarget(wlAdmin, lookAlike, 'account'), { ok: true })
    assert.deepEqual(decideUserTarget(financeStaff, lookAlike, 'account'), { ok: false, reason: 'staff_account' })
  })

  // Owner 2026-12-18: a Whitelabel Admin is deactivated, logged out, reset or deleted by a Super Admin only, not by a
  // peer Whitelabel Admin nor by staff holding staff management.
  it("a Whitelabel Admin's account is acted on by the platform Super Admin only", () => {
    const peer = account({ roles: ['Whitelabel Admin'], whitelabelAdmin: true })
    assert.deepEqual(decideUserTarget(wlAdmin, peer, 'account'), { ok: false, reason: 'whitelabel_admin' })
    assert.deepEqual(decideUserTarget(financeStaff, peer, 'account'), { ok: false, reason: 'staff_account' })
    assert.deepEqual(decideUserTarget(wlAdmin, peer, 'player'), { ok: false, reason: 'staff_account' })
    assert.deepEqual(decideUserTarget(platform, peer, 'account'), { ok: true })
  })

  it('an account whose every role was revoked is no longer staff', () => {
    assert.deepEqual(decideUserTarget(financeStaff, account({ roles: [] }), 'account'), { ok: true })
  })

  it('an agent acts only on a player of its own subtree', () => {
    assert.deepEqual(decideUserTarget(agent, account({ inCallerDownline: true }), 'player'), { ok: true })
    assert.deepEqual(decideUserTarget(agent, account(), 'player'), { ok: false, reason: 'not_own_player' })
  })

  it('an agent never acts on staff, nor across tenants', () => {
    for (const scope of ['player', 'account'] as const) {
      assert.deepEqual(decideUserTarget(agent, account({ roles: ['Deposit Staff'], inCallerDownline: true }), scope), { ok: false, reason: 'staff_account' })
      assert.deepEqual(decideUserTarget(agent, account({ tenant: 'kondareddi-com', inCallerDownline: true }), scope), { ok: false, reason: 'other_tenant' })
    }
  })
})

describe('callerFromContext and isPlatformAdmin', () => {
  it('reads a tenant admin with its tenant and staff-management permission', () => {
    const ctx = { user: { sub: '12', type: 'admin', roles: ['Whitelabel Admin'] }, tenant: WL, permissions: [{ domain: 'roles', actions: ['assign'] }] }
    // Flat roles:assign grants security.support-admins:update (config/nestedPermissions.ts).
    assert.deepEqual(callerFromContext(ctx), { kind: 'admin', platformAdmin: false, tenant: WL, mayManageStaff: true })
  })

  it('player permissions alone do not manage staff', () => {
    const ctx = { user: { sub: '12', type: 'admin', roles: [] }, tenant: WL, permissions: [{ domain: 'players', actions: ['view', 'manage', 'write'] }] }
    assert.equal(callerFromContext(ctx).mayManageStaff, false)
  })

  it('platform standing is all:* — a Super-Admin-like role name alone is nothing', () => {
    const named = { user: { sub: '1', type: 'admin', roles: ['Super Admin'] }, tenant: 'default', permissions: [] }
    assert.equal(isPlatformAdmin(named), false)
    assert.equal(callerFromContext(named).platformAdmin, false)
    const holder = { ...named, permissions: [{ domain: 'all', actions: ['*'] }] }
    assert.equal(isPlatformAdmin(holder), true)
    assert.equal(callerFromContext(holder).platformAdmin, true)
    assert.equal(isPlatformAdmin({ permissions: [{ domain: 'all', actions: ['*'] }] }), false, 'no session, no standing')
  })

  it('an agent session is an agent and never platform, whatever it carries', () => {
    const ctx = { user: { type: 'agent', agentId: 'a-1', sub: 'a-1' }, tenant: WL, permissions: [{ domain: 'all', actions: ['*'] }] }
    assert.deepEqual(callerFromContext(ctx), { kind: 'agent', platformAdmin: false, tenant: WL, mayManageStaff: false })
    assert.equal(isPlatformAdmin(ctx), false)
  })

  it('a Super Admin working inside a whitelabel is placed in that whitelabel', () => {
    const ctx = { user: { sub: '1', type: 'admin', roles: ['Super Admin'] }, tenant: WL, directorMode: 'whitelabel', directorWhitelabelId: 'kondareddi-com', permissions: [] }
    assert.equal(callerFromContext(ctx).tenant, 'kondareddi-com')
  })

  it('requirePlatformAdmin refuses no session, an agent and tenant staff; lets the platform through', () => {
    assert.throws(() => requirePlatformAdmin({}, 'do it'), { message: 'Unauthorized: authentication required' })
    const refusal = { message: 'Forbidden: only the platform Super Admin can do it' }
    assert.throws(() => requirePlatformAdmin({ user: { type: 'agent', agentId: 'a' }, permissions: [{ domain: 'all', actions: ['*'] }] }, 'do it'), refusal)
    assert.throws(() => requirePlatformAdmin({ user: { sub: '5', type: 'admin', roles: ['Whitelabel Admin'] }, permissions: [{ domain: 'finance', actions: ['write'] }, { domain: 'credit', actions: ['write'] }] }, 'do it'), refusal)
    assert.doesNotThrow(() => requirePlatformAdmin({ user: { sub: '1', type: 'admin', roles: ['Super Admin'] }, permissions: [{ domain: 'all', actions: ['*'] }] }, 'do it'))
  })
})

describe('assertCanActOnUser (account reader replaced, database a tripwire)', () => {
  let dbTouches = 0
  let reads: number[] = []
  let accounts: Record<number, Omit<TargetAccount, 'inCallerDownline'>> = {}

  beforeEach(() => {
    dbTouches = 0
    reads = []
    accounts = {
      1: { tenant: 'default', roles: ['Super Admin'], platformAccount: true },
      10: { tenant: WL, roles: [], platformAccount: false },
      11: { tenant: WL, roles: [], platformAccount: false },
      20: { tenant: WL, roles: ['Deposit Staff'], platformAccount: false },
      21: { tenant: WL, roles: ['Whitelabel Admin'], platformAccount: false, whitelabelAdmin: true },
      30: { tenant: 'kondareddi-com', roles: [], platformAccount: false },
    }
    mock.method(pool as any, 'query', async () => { dbTouches++; throw new Error('DB_TOUCHED') })
    mock.method(pool as any, 'connect', async () => { dbTouches++; throw new Error('DB_TOUCHED') })
    mock.method(UserTargetReader.prototype, 'read', async (id: number) => { reads.push(id); return accounts[id] ?? null })
    // The agent's subtree holds player 10 only.
    mock.method(PlayerAuthService.prototype, 'getAgentPlayerIds', async () => [10])
  })
  afterEach(() => {
    try {
      assert.equal(dbTouches, 0, 'assertCanActOnUser reached the database itself')
    } finally {
      mock.restoreAll()
    }
  })

  const admin = (tenant: string, permissions: unknown[]) => ({ user: { sub: '7', type: 'admin', roles: [] }, tenant, whitelabel: { id: tenant }, permissions })
  const agentCtx = () => ({ user: { type: 'agent', agentId: 'a-1', sub: 'a-1', isReadOnly: false }, tenant: WL, whitelabel: { id: WL }, permissions: deriveAgentPermissions(['sports', 'casino', 'matka']) })
  const PLAYER_ADMIN = [{ domain: 'players', actions: ['manage', 'write'] }]
  const STAFF_ADMIN = [...PLAYER_ADMIN, { domain: 'roles', actions: ['assign'] }]

  it('refuses no session before anything else', async () => {
    await assert.rejects(assertCanActOnUser({}, 10, 'suspend'), { message: 'Unauthorized: authentication required' })
    assert.deepEqual(reads, [])
  })

  it("answers another tenant's id and a missing id the same: User not found", async () => {
    await assert.rejects(assertCanActOnUser(admin(WL, PLAYER_ADMIN), 30, 'change the status of'), { message: 'User not found' })
    await assert.rejects(assertCanActOnUser(admin(WL, PLAYER_ADMIN), 999, 'change the status of'), { message: 'User not found' })
  })

  it('refuses staff on a player action, and on an account action without staff management', async () => {
    await assert.rejects(assertCanActOnUser(admin(WL, STAFF_ADMIN), 20, 'change the password of'), { message: 'Forbidden: insufficient permissions to change the password of this user' })
    await assert.rejects(assertCanActOnUser(admin(WL, PLAYER_ADMIN), 20, 'change the status of', 'account'), { message: 'Forbidden: insufficient permissions to change the status of this user' })
    await assertCanActOnUser(admin(WL, STAFF_ADMIN), 20, 'change the status of', 'account')
  })

  it("refuses a Whitelabel Admin's account to everyone but the platform Super Admin", async () => {
    await assert.rejects(assertCanActOnUser(admin(WL, STAFF_ADMIN), 21, 'change the status of', 'account'), { message: 'Forbidden: only a Super Admin can change the status of a Whitelabel Admin' })
    await assertCanActOnUser(admin(WL, [{ domain: 'all', actions: ['*'] }]), 21, 'change the status of', 'account')
  })

  it('refuses the platform Super Admin to default-tenant staff', async () => {
    await assert.rejects(assertCanActOnUser(admin('default', STAFF_ADMIN), 1, 'log out', 'account'), { message: 'Forbidden: insufficient permissions to log out this user' })
  })

  it('lets the platform Super Admin through without reading the account', async () => {
    await assertCanActOnUser(admin('default', [{ domain: 'all', actions: ['*'] }]), 30, 'suspend')
    assert.deepEqual(reads, [])
  })

  it("an agent is refused a player outside its subtree with the subtree's own message, before the account is read", async () => {
    for (const id of [11, 20, 30, 999]) {
      await assert.rejects(assertCanActOnUser(agentCtx(), id, 'suspend'), { message: 'Unauthorized: You do not have permission to suspend this player' })
    }
    assert.deepEqual(reads, [], 'nothing is read about an id outside the subtree')
    await assertCanActOnUser(agentCtx(), 10, 'suspend')
    assert.deepEqual(reads, [10])
  })

  it('an agent is refused a staff account even inside its subtree', async () => {
    accounts[10] = { tenant: WL, roles: ['Deposit Staff'], platformAccount: false }
    await assert.rejects(assertCanActOnUser(agentCtx(), 10, 'log out', 'account'), { message: 'Forbidden: insufficient permissions to log out this user' })
  })
})
