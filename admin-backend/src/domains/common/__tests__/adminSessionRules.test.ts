/**
 * Who counts as an admin-panel session (domains/common/adminSessionRules.ts).
 *
 * Measured before (security port of the sibling fork's 2026-12-08 incident): the player API signs its tokens with
 * the same JWT_SECRET and players live in the same `users` table, so a player's token
 * (`{ sub, userId, tenant, v }`, user-backend authService.signToken) verified here, fell into the admin flow and,
 * being active with a matching token_version, became `ctx.user` with no permissions. Role names were read from the
 * token, so a token naming itself "Super Admin" was one, and a role merely named like it inside a whitelabel tenant
 * unlocked platform-wide director mode.
 *
 * No database required.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { classifyToken, decideAdminSession, effectiveRoleNames } from '../adminSessionRules.js'

describe('classifyToken: which tokens this backend honours as which principal', () => {
  it('honours an admin token as the login mutation now mints it', () => {
    assert.equal(classifyToken({ sub: '12', name: 'a', roles: ['Support'], type: 'admin', v: 3 }), 'admin')
  })

  it('still honours an admin token minted before tokens carried a type, so nobody is signed out', () => {
    assert.equal(classifyToken({ sub: '12', name: 'a', roles: ['Support'], v: 3 }), 'admin')
    assert.equal(classifyToken({ sub: '12', name: 'a', roles: [] }), 'admin')
  })

  it("refuses the player API's token: it carries userId and no type", () => {
    // user-backend/src/domains/user/services/authService.ts signToken
    assert.equal(classifyToken({ sub: '77', userId: 77, tenant: 'default', v: 0 }), 'unsupported')
    // Even if it also names roles, it is not an admin token.
    assert.equal(classifyToken({ sub: '77', userId: 77, tenant: 'default', roles: ['Super Admin'] }), 'unsupported')
  })

  it('names agent and CRM tokens, and refuses an agent token without its agent id', () => {
    assert.equal(classifyToken({ sub: 'a-1', agentId: 'a-1', type: 'agent', roles: [] }), 'agent')
    assert.equal(classifyToken({ sub: 'a-1', type: 'agent', roles: [] }), 'unsupported')
    assert.equal(classifyToken({ sub: 'a-1', agentId: '', type: 'agent' }), 'unsupported')
    assert.equal(classifyToken({ sub: 'c-1', type: 'crm', tenant: 't' }), 'crm')
  })

  it('refuses any other type, and anything that is not a payload', () => {
    for (const type of ['player', 'user', 'ADMIN', '', 1, null]) {
      assert.equal(classifyToken({ sub: '12', type }), 'unsupported', `type ${JSON.stringify(type)}`)
    }
    for (const payload of [null, undefined, 'token', 12, []]) {
      assert.equal(classifyToken(payload), 'unsupported', JSON.stringify(payload))
    }
  })
})

describe('effectiveRoleNames: a Super Admin role counts only in the platform tenant', () => {
  it('keeps every role of an account whose home is the default tenant', () => {
    assert.deepEqual(effectiveRoleNames('default', ['Super Admin', 'Support']), ['Super Admin', 'Support'])
  })

  it('drops names matching the platform pattern inside a whitelabel tenant, and keeps the rest', () => {
    assert.deepEqual(effectiveRoleNames('brand-a', ['Super Admin', 'Support']), ['Support'])
    assert.deepEqual(effectiveRoleNames('brand-a', ['super_admin', 'SuperAdmin', 'Supervisor Admin']), [])
    assert.deepEqual(effectiveRoleNames('brand-a', ['Whitelabel Admin', 'Finance Manager']), ['Whitelabel Admin', 'Finance Manager'])
  })
})

describe('decideAdminSession: the account must exist, be active, be current and hold a role', () => {
  const live = { status: 'active', tokenVersion: 4 }

  it('honours a current token of an active account that holds a role', () => {
    assert.deepEqual(decideAdminSession({ tokenVersionClaim: 4, state: live, roles: ['Support'] }), { ok: true })
  })

  it('refuses a missing account, a non-active one and a stale token', () => {
    assert.deepEqual(decideAdminSession({ tokenVersionClaim: 0, state: null, roles: ['Support'] }), { ok: false, reason: 'user_missing' })
    for (const status of ['inactive', 'suspended']) {
      assert.deepEqual(decideAdminSession({ tokenVersionClaim: 4, state: { status, tokenVersion: 4 }, roles: ['Support'] }), { ok: false, reason: 'not_active' })
    }
    assert.deepEqual(decideAdminSession({ tokenVersionClaim: 3, state: live, roles: ['Support'] }), { ok: false, reason: 'stale_token' })
  })

  it('counts a token minted before tokens carried a version as version 0', () => {
    assert.deepEqual(decideAdminSession({ tokenVersionClaim: undefined, state: { status: 'active', tokenVersion: 0 }, roles: ['Support'] }), { ok: true })
    assert.deepEqual(decideAdminSession({ tokenVersionClaim: undefined, state: live, roles: ['Support'] }), { ok: false, reason: 'stale_token' })
  })

  it('refuses an account holding no role: a player is not an admin session', () => {
    assert.deepEqual(decideAdminSession({ tokenVersionClaim: 4, state: live, roles: [] }), { ok: false, reason: 'no_admin_role' })
  })
})

describe('the wiring that applies these rules', () => {
  // Read from source, as subscriptionAuth.test.ts reads index.ts: the context builder runs only when a server boots.
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), 'src', ...parts), 'utf8')

  it('buildGraphqlContext takes the Super Admin decision from buildAuthContext, not from role names', () => {
    const index = read('index.ts')
    const builder = index.slice(index.indexOf('async function buildGraphqlContext('))
    assert.match(builder, /const isSuperAdmin = auth\?\.isPlatformAdmin === true/)
    assert.doesNotMatch(builder.slice(0, builder.indexOf('getCurrentWhitelabel({ request: { headers: {} } })')), /\.roles/)
  })

  it('buildAuthContext reads the roles from the database and the login mutation mints admin-typed tokens', () => {
    const authSource = read('domains', 'common', 'auth.ts')
    assert.match(authSource, /effectiveRoleNames\(homeTenant, await getUserRoleNames\(userIdNum, homeTenant\)\)/)
    assert.doesNotMatch(authSource, /base\.user\.roles/, 'role names are read from the token again')
    const login = read('domains', 'users', 'resolvers', 'mutations.ts')
    assert.match(login, /signJwt\(\{ sub: String\(user\.id\), name: user\.name, roles: user\.roles, type: 'admin', v: session\.tokenVersion \}\)/)
  })
})
