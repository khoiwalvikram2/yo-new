/**
 * Who is an admin-panel session, and with which roles: the security port of the sibling fork's 2026-12-08 incident.
 *
 * Measured before (2026-12-13, by reading buildAuthContext and the login mutation):
 *   - user-backend signs player tokens (`{ sub, userId, tenant, v }`) with the same JWT_SECRET. Such a token verified
 *     here, fell into the admin flow and, the player being active with a matching token_version, became `ctx.user`
 *     with no permissions, which every resolver checking only for a session accepted (the WebSocket too);
 *   - the role names came from the token, so `roles: ['Super Admin']` in a token was a Super Admin: director mode,
 *     X-Admin-Mode, and every check that reads `ctx.user.roles`;
 *   - a role merely named "Super Admin" inside a whitelabel tenant was the platform Super Admin;
 *   - a caller with no token reached every resolver, which each had to refuse on its own;
 *   - a deactivated admin with the right password was told so, which confirmed the password.
 *
 * Driven through buildAuthContext, the guarded resolver map and the login mutation, against the isolated Matka QA
 * database only (never the main database), inside transactions that are rolled back.
 *   node --env-file=admin-backend/.env <scratchpad>/qa-run.mjs --fixture src/domains/common/__tests__/adminSessionRoles.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const auth = await import('../auth.js')
const { usersMutationResolvers } = await import('../../users/resolvers/mutations.js')
const { domainResolvers } = await import('../../index.js')
const { AUTHENTICATION_REQUIRED_MESSAGE } = await import('../../crmSurfaceGuard.js')
const Query = domainResolvers.Query as Record<string, any>
const Mutation = domainResolvers.Mutation as Record<string, any>

const PASSWORD = 'QaSessions-Passw0rd!'
let HASH = ''
test.before(async () => {
  await guard(pool)
  HASH = await auth.hashPassword(PASSWORD)
})
test.after(async () => {
  await pool.end()
  const { closeRedisEmitter } = await import('@src/realtime/redisPubsub.js')
  await closeRedisEmitter().catch(() => {})
})
test.afterEach(() => mock.restoreAll())

const SESSION_ENDED = auth.SESSION_ENDED_MESSAGE
const at = (root: 'Query' | 'Mutation', fieldName: string) => ({ parentType: { name: root }, fieldName })
const reqWith = (token: string | null, headers: Record<string, string> = {}) => ({
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
  url: '/graphql',
})
const sign = (payload: Record<string, unknown>) => auth.signJwt(payload as never)
/** The context buildGraphqlContext hands the resolvers, for a request the panel sends for `tenant`. */
const surfaceCtx = (built: object, tenant: string) => ({ ...built, tenant, whitelabel: { id: tenant }, request: { headers: { 'x-whitelabel-id': tenant } } })
const loginCtx = (tenant: string) => ({ tenant, whitelabel: { id: tenant }, request: { headers: {}, ip: '10.13.12.26' } })

/** A transaction holding a fresh whitelabel tenant, with the db client routed into it. */
async function inTenant(fn: (tx: any, f: Awaited<ReturnType<typeof fixture>>, h: ReturnType<typeof helpers>) => Promise<void>) {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const f = await fixture(tx)
    await fn(tx, f, helpers(tx))
  })
}

function helpers(tx: any) {
  const stamp = randomUUID().slice(0, 8)
  async function role(tenant: string, name: string, perms: Array<[string, string]> = []) {
    const [r] = await tx.insert(t.roles).values({ tenant, name }).returning()
    for (const [domain, action] of perms) {
      await tx.insert(t.permissions).values({ tenant, domain, action }).onConflictDoNothing()
      const [p] = await tx.select().from(t.permissions)
        .where(and(eq(t.permissions.tenant, tenant), eq(t.permissions.domain, domain), eq(t.permissions.action, action)))
      await tx.insert(t.rolePermissions).values({ tenant, roleId: r.id, permissionId: p.id })
    }
    return r
  }
  async function account(tenant: string, label: string, roleRows: Array<{ id: number }>, status = 'active') {
    const email = `qa-sess-${label}-${stamp}@example.com`
    const [u] = await tx.insert(t.users).values({ tenant, name: `QA ${label}`, email, passwordHash: HASH, status }).returning()
    for (const r of roleRows) await tx.insert(t.userRoles).values({ tenant, userId: u.id, roleId: r.id })
    return { ...u, email }
  }
  return { role, account }
}

test('a player token signed with the same secret is no session, on any field but the sign-in ones', async () => {
  await inTenant(async (_tx, f) => {
    const player = await f.player()
    // Exactly what user-backend/src/domains/user/services/authService.ts signToken mints.
    const token = sign({ sub: String(player.id), userId: player.id, tenant: f.tenant, v: 0 })
    const built = await auth.buildAuthContext(reqWith(token), f.tenant)
    assert.equal(built.user, undefined, 'a player token named a user')
    assert.equal(built.authRejected?.reason, 'session_ended')
    const ctx = surfaceCtx(built, f.tenant)
    assert.throws(() => Query.whitelabels(undefined, {}, ctx, at('Query', 'whitelabels')), { message: SESSION_ENDED })
    assert.throws(() => Mutation.adjustWallet(undefined, { userId: String(player.id), amount: 1 }, ctx, at('Mutation', 'adjustWallet')), { message: SESSION_ENDED })
    assert.equal(await Query.health(undefined, {}, ctx, at('Query', 'health')), 'ok')
  })
})

test('a role-less account is refused even when its token says admin and Super Admin', async () => {
  await inTenant(async (_tx, f, h) => {
    const player = await f.player()
    const forged = sign({ sub: String(player.id), name: 'x', roles: ['Super Admin'], type: 'admin', v: 0 })
    const built = await auth.buildAuthContext(reqWith(forged, { 'x-admin-mode': 'core' }), f.tenant)
    assert.equal(built.user, undefined)
    assert.equal(built.authRejected?.reason, 'session_ended')
    assert.equal(built.isPlatformAdmin, undefined)

    // The same for an account with no wallet either, in the platform tenant, minted the old way (no type).
    const bare = await h.account('default', 'bare', [])
    const legacy = await auth.buildAuthContext(reqWith(sign({ sub: String(bare.id), name: 'x', roles: ['Super Admin'], v: 0 })), 'default')
    assert.equal(legacy.user, undefined)
    assert.equal(legacy.authRejected?.reason, 'session_ended')
  })
})

test('roles come from the database: a staff token claiming Super Admin keeps its own roles and gets no director mode', async () => {
  await inTenant(async (_tx, f, h) => {
    const support = await h.role(f.tenant, 'QA Support', [['players.list', 'view']])
    const staff = await h.account(f.tenant, 'staff', [support])
    for (const type of ['admin', undefined]) {
      // A token minted before tokens carried a type is still honoured, and holds no more than a current one.
      const token = sign({ sub: String(staff.id), name: 'x', roles: ['Super Admin'], ...(type ? { type } : {}), v: 0 })
      for (const mode of [undefined, 'core', 'whitelabel']) {
        const built = await auth.buildAuthContext(reqWith(token, mode ? { 'x-admin-mode': mode, 'x-whitelabel-id': 'default' } : {}), f.tenant)
        assert.deepEqual(built.user?.roles, ['QA Support'], `type ${type} mode ${mode}`)
        assert.equal(built.isPlatformAdmin, undefined)
        assert.equal(built.directorMode, undefined)
        assert.deepEqual(built.permissions, [{ domain: 'players.list', actions: ['view'] }])
      }
    }
    // Through the surface: the session works, as itself.
    const built = await auth.buildAuthContext(reqWith(sign({ sub: String(staff.id), name: 'x', roles: ['Super Admin'], type: 'admin', v: 0 })), f.tenant)
    const listed = await Query.whitelabels(undefined, {}, surfaceCtx(built, f.tenant), at('Query', 'whitelabels'))
    assert.deepEqual(listed.map((w: { id: string }) => w.id), [f.tenant], 'a staff session listed brands beyond its own')
  })
})

test('a role named Super Admin inside a whitelabel tenant is not the platform Super Admin', async () => {
  await inTenant(async (_tx, f, h) => {
    const lookalike = await h.role(f.tenant, 'Super Admin', [['all', '*']])
    const support = await h.role(f.tenant, 'QA Support', [['players.list', 'view']])
    const both = await h.account(f.tenant, 'both', [lookalike, support])
    const built = await auth.buildAuthContext(
      reqWith(sign({ sub: String(both.id), name: 'x', roles: ['Super Admin'], type: 'admin', v: 0 }), { 'x-admin-mode': 'whitelabel', 'x-whitelabel-id': 'default' }),
      f.tenant,
    )
    assert.deepEqual(built.user?.roles, ['QA Support'])
    assert.equal(built.isPlatformAdmin, undefined)
    assert.equal(built.directorMode, undefined)

    // Holding only the look-alike is holding no role.
    const only = await h.account(f.tenant, 'only', [lookalike])
    const refused = await auth.buildAuthContext(reqWith(sign({ sub: String(only.id), name: 'x', roles: ['Super Admin'], type: 'admin', v: 0 })), f.tenant)
    assert.equal(refused.user, undefined)
    assert.equal(refused.authRejected?.reason, 'session_ended')
  })
})

test('the Super Admin of the platform tenant is still the platform Super Admin, in core mode by default', async () => {
  await inTenant(async (_tx, _f, h) => {
    const superRole = await h.role('default', 'Super Admin', [['all', '*']])
    const root = await h.account('default', 'root', [superRole])
    // Even with no role names in the token at all: they are read from the database.
    const built = await auth.buildAuthContext(reqWith(sign({ sub: String(root.id), name: 'x', roles: [], type: 'admin', v: 0 })), 'default')
    assert.deepEqual(built.user?.roles, ['Super Admin'])
    assert.equal(built.isPlatformAdmin, true)
    assert.equal(built.directorMode, 'core')
    assert.ok(built.permissions?.some((p) => p.domain === 'all' && p.actions.includes('*')))
  })
})

test('a caller with no token reaches neither the whitelabel list nor adjustWallet', async () => {
  await inTenant(async (_tx, f) => {
    const built = await auth.buildAuthContext(reqWith(null), f.tenant)
    assert.deepEqual(built, {})
    const ctx = surfaceCtx(built, f.tenant)
    assert.throws(() => Query.whitelabels(undefined, {}, ctx, at('Query', 'whitelabels')), { message: AUTHENTICATION_REQUIRED_MESSAGE })
    // A non-numeric id: the resolver would answer "Invalid userId" if it were reached.
    assert.throws(() => Mutation.adjustWallet(undefined, { userId: 'not-a-number', amount: 1 }, ctx, at('Mutation', 'adjustWallet')), { message: AUTHENTICATION_REQUIRED_MESSAGE })
    const brand = await Query.whitelabelCurrent(undefined, {}, ctx, at('Query', 'whitelabelCurrent'))
    assert.ok(brand === null || typeof brand?.id === 'string', 'the sign-in branding stopped answering')
  })
})

test('sign-in mints an admin-typed token with the database roles, and that token is a session', async () => {
  await inTenant(async (_tx, f, h) => {
    const lookalike = await h.role(f.tenant, 'Super Admin')
    const support = await h.role(f.tenant, 'QA Support', [['players.list', 'view']])
    const staff = await h.account(f.tenant, 'signin', [lookalike, support])
    const out: any = await usersMutationResolvers.login(undefined, { input: { email: staff.email, password: PASSWORD } }, loginCtx(f.tenant))
    const claims = auth.verifyJwt(out.token) as any
    assert.equal(claims.type, 'admin')
    assert.deepEqual(claims.roles, ['QA Support'], 'the look-alike role went into the token')
    assert.deepEqual(out.roles, ['QA Support'])
    const built = await auth.buildAuthContext(reqWith(out.token), f.tenant)
    assert.equal(built.user?.sub, String(staff.id), 'the token sign-in just issued was refused')
  })
})

test('sign-in refuses a suspended account, a role-less one and a look-alike-only one with the wrong-password answer', async () => {
  await inTenant(async (tx, f, h) => {
    const support = await h.role(f.tenant, 'QA Support', [['players.list', 'view']])
    const lookalike = await h.role(f.tenant, 'Super Admin')
    const cases = [
      await h.account(f.tenant, 'suspended', [support], 'suspended'),
      await h.account(f.tenant, 'inactive', [support], 'inactive'),
      await h.account(f.tenant, 'roleless', []),
      await h.account(f.tenant, 'lookalike', [lookalike]),
    ]
    for (const account of cases) {
      await assert.rejects(
        usersMutationResolvers.login(undefined, { input: { email: account.email, password: PASSWORD } }, loginCtx(f.tenant)),
        { message: 'Invalid credentials' },
        account.email,
      )
      const failed = await tx.select().from(t.auditLogs)
        .where(and(eq(t.auditLogs.tenant, f.tenant), eq(t.auditLogs.action, 'login_failed'), eq(t.auditLogs.resourceId, String(account.id))))
      assert.equal(failed.length, 1, `no failed sign-in was recorded for ${account.email}`)
    }
  })
})

test('an agent session is unchanged, and carries no role from its token', async () => {
  await inTenant(async (_tx, f) => {
    const agent = await f.agent('SHARING')
    const token = sign({ sub: agent.id, agentId: agent.id, type: 'agent', name: 'qa agent', roles: ['Super Admin'], v: Number(agent.tokenVersion) || 0 })
    const built = await auth.buildAuthContext(reqWith(token), f.tenant)
    assert.equal(built.user?.agentId, agent.id)
    assert.deepEqual(built.user?.roles, [])
    assert.equal(built.isPlatformAdmin, undefined)
    assert.ok((built.permissions ?? []).length > 0, 'the agent lost its derived permissions')
    // An agent-typed token without its agent id is no session.
    const noId = await auth.buildAuthContext(reqWith(sign({ sub: agent.id, type: 'agent', name: 'x', roles: [], v: 0 })), f.tenant)
    assert.equal(noId.authRejected?.reason, 'session_ended')
  })
})
