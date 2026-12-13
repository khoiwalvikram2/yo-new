/**
 * What the admin surface answers a caller whose token was refused, an admin who must change its password, and an
 * agent asking for an admin-only read (domains/crmSurfaceGuard.ts).
 *
 * Measured before: a suspended agent's open tab got "Forbidden: insufficient permissions to access agents" and
 * kept navigating until a reload (SCO-08); a whitelabel admin naming another tenant got a bare HTTP 500 (SCO-10);
 * Reset Password changed nothing (SYS-08); a sub-agent read matka configuration, Snapshot Health and any player's
 * phone number through movePlayerToAgentPreCheck (SCO-05).
 *
 * No database required: the guard decides before any resolver runs.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  AUTHENTICATION_REQUIRED_MESSAGE,
  CRM_SIGN_IN_REQUIRED_MESSAGE,
  guardAdminSurface,
  PASSWORD_CHANGE_REQUIRED_MESSAGE,
} from '../../crmSurfaceGuard.js'
import { AGENT_EXCLUDED_OPERATIONS } from '../agentExcludedOperations.js'

const SESSION_ENDED = 'Unauthorized: session invalid. Please sign in again.'
const revoked = { authRejected: { reason: 'session_ended', message: SESSION_ENDED } }
const otherTenant = {
  authRejected: { reason: 'access_denied', message: 'Access denied: Whitelabel Admins can only access their own tenant' },
}
const mustChangePassword = {
  user: { sub: '42', type: 'admin', roles: ['Support'] },
  permissions: [],
  passwordChangeRequired: true,
}
const agent = { user: { sub: 'a1', type: 'agent', agentId: 'a1' }, permissions: [{ domain: 'matka', actions: ['read'] }] }
const admin = { user: { sub: '2', type: 'admin', roles: ['Whitelabel Admin'] }, permissions: [{ domain: 'matka', actions: ['read'] }] }

const as = (root: 'Query' | 'Mutation', fieldName: string) => ({ parentType: { name: root }, fieldName })

describe('a refused token gets one answer on every admin field', () => {
  const map = guardAdminSurface({
    usersPage: () => 'ran',
    agents: () => 'ran',
    health: () => 'ok',
    whitelabelCurrent: () => 'brand',
    whitelabel: () => 'brand',
    login: () => 'token',
    logout: () => 'bye',
  })

  it('ends the session on an ordinary field, in words the panel treats as "Session ended"', () => {
    assert.throws(() => map.usersPage(undefined, {}, revoked, as('Query', 'usersPage')), /session invalid/)
    // admin/src/shared/core/api.ts ends the session on these and not on a permission error.
    assert.match(SESSION_ENDED, /token invalid|session invalid|token expired/)
    assert.doesNotMatch(SESSION_ENDED, /insufficient permissions|permission denied|not allowed|forbidden.*permissions/i)
    assert.doesNotMatch(SESSION_ENDED, /account is suspended|account is blocked|account is not active/i)
  })

  it('refuses the agent read namespace but still lets the owner sign in, and out, again', () => {
    // Query.agents is the agent reads; Mutation.agents is where agentLogin lives.
    assert.throws(() => map.agents(undefined, {}, revoked, as('Query', 'agents')), /session invalid/)
    assert.equal(map.agents(undefined, {}, revoked, as('Mutation', 'agents')), 'ran')
    assert.equal(map.login(undefined, {}, revoked, as('Mutation', 'login')), 'token')
    assert.equal(map.logout(undefined, {}, revoked, as('Mutation', 'logout')), 'bye')
  })

  it('still serves liveness and the sign-in page branding', () => {
    assert.equal(map.health(undefined, {}, revoked, as('Query', 'health')), 'ok')
    assert.equal(map.whitelabelCurrent(undefined, {}, revoked, as('Query', 'whitelabelCurrent')), 'brand')
    assert.equal(map.whitelabel(undefined, {}, revoked, as('Query', 'whitelabel')), 'brand')
  })

  it('refuses when it cannot tell which root the field is on', () => {
    assert.throws(() => map.login(undefined, {}, revoked, undefined), /session invalid/)
  })

  it('names the reason for a session used from the wrong tenant', () => {
    assert.throws(
      () => map.usersPage(undefined, {}, otherTenant, as('Query', 'usersPage')),
      /Access denied: Whitelabel Admins can only access their own tenant/
    )
  })

  it('refuses a caller who sent no token on an ordinary field (see the anonymous block below)', () => {
    assert.throws(() => map.usersPage(undefined, {}, {}, as('Query', 'usersPage')), /^Error: Unauthorized: authentication required$/)
  })
})

/**
 * A caller with no session at all reaches the pre-session fields and nothing else.
 *
 * Measured before (security port, 2026-12-13): the guard refused CRM principals and refused tokens, but let an
 * anonymous caller through to every resolver, each of which had to remember its own check; `audit:unprobed` and the
 * probe's anonymous pass exist because some did not. Default-deny closes that for every field at once.
 */
describe('a caller with no session reaches only the pre-session fields', () => {
  const map = guardAdminSurface({
    usersPage: () => 'ran',
    whitelabels: () => 'ran',
    adjustWallet: () => 'ran',
    agents: () => 'namespace',
    health: () => 'ok',
    whitelabelCurrent: () => 'brand',
    whitelabel: () => 'brand',
    login: () => 'token',
    logout: () => 'bye',
    changeAdminPassword: () => 'changed',
  })
  const anonymous = {}

  it('refuses every other field before the resolver runs, in the words the resolvers already used', () => {
    assert.throws(() => map.whitelabels(undefined, {}, anonymous, as('Query', 'whitelabels')), { message: AUTHENTICATION_REQUIRED_MESSAGE })
    assert.throws(() => map.adjustWallet(undefined, {}, anonymous, as('Mutation', 'adjustWallet')), { message: AUTHENTICATION_REQUIRED_MESSAGE })
    assert.throws(() => map.changeAdminPassword(undefined, {}, anonymous, as('Mutation', 'changeAdminPassword')), /authentication required/)
    // Query.agents is the agent reads; only Mutation.agents (where agentLogin lives) is pre-session.
    assert.throws(() => map.agents(undefined, {}, anonymous, as('Query', 'agents')), /authentication required/)
    // An undefined context is a caller with no session too.
    assert.throws(() => map.usersPage(undefined, {}, undefined, as('Query', 'usersPage')), /authentication required/)
  })

  it('serves sign-in, sign-out, liveness and the sign-in branding', () => {
    assert.equal(map.login(undefined, {}, anonymous, as('Mutation', 'login')), 'token')
    assert.equal(map.logout(undefined, {}, anonymous, as('Mutation', 'logout')), 'bye')
    assert.equal(map.agents(undefined, {}, anonymous, as('Mutation', 'agents')), 'namespace')
    assert.equal(map.health(undefined, {}, anonymous, as('Query', 'health')), 'ok')
    assert.equal(map.whitelabelCurrent(undefined, {}, anonymous, as('Query', 'whitelabelCurrent')), 'brand')
    assert.equal(map.whitelabel(undefined, {}, anonymous, as('Query', 'whitelabel')), 'brand')
  })

  it('refuses when it cannot tell which root the field is on', () => {
    assert.throws(() => map.login(undefined, {}, anonymous, undefined), /authentication required/)
    assert.throws(() => map.health(undefined, {}, anonymous, {}), /authentication required/)
  })

  it('answers in words the admin panel neither toasts nor signs out on when it holds no session', () => {
    // admin/src/shared/core/api.ts: this matches isSessionEndingAuthError, so a query refused this way is not
    // toasted, and the sign-out it would trigger runs only when the browser holds a token, which it would have sent.
    assert.match(AUTHENTICATION_REQUIRED_MESSAGE, /unauthorized:\s*authentication required/i)
    assert.doesNotMatch(AUTHENTICATION_REQUIRED_MESSAGE, /insufficient permissions|permission denied|not allowed|forbidden.*permissions/i)
  })

  it('leaves a signed-in admin and agent alone', () => {
    assert.equal(map.whitelabels(undefined, {}, admin, as('Query', 'whitelabels')), 'ran')
    assert.equal(map.usersPage(undefined, {}, agent, as('Query', 'usersPage')), 'ran')
  })
})

describe('the crm* fields: a caller with no session reaches only the CRM sign-in', () => {
  const map = guardAdminSurface({
    crmLogin: () => 'token',
    crmMe: () => null,
    crmUsers: () => 'ran',
    crmCreateUser: () => 'ran',
    crmChangeOwnPassword: () => 'ran',
  })
  const crm = { crmUser: { id: 'u1', name: 'Desk', tenant: 't', status: 'ACTIVE' }, permissions: [] }

  it('refuses every crm field but crmLogin and crmMe, in the words requireCrmUser uses', () => {
    for (const [root, name] of [['Query', 'crmUsers'], ['Mutation', 'crmCreateUser'], ['Mutation', 'crmChangeOwnPassword']] as const) {
      assert.throws(() => (map as any)[name](undefined, {}, {}, as(root, name)), { message: CRM_SIGN_IN_REQUIRED_MESSAGE }, name)
      // A refused admin token is no CRM session either.
      assert.throws(() => (map as any)[name](undefined, {}, revoked, as(root, name)), /CRM sign-in required/, name)
    }
    assert.throws(() => map.crmUsers(undefined, {}, {}, undefined), /CRM sign-in required/)
  })

  it('serves the CRM sign-in, and crmMe, whose null answer is how the CRM app ends a finished session', () => {
    // crm/src/components/AppShell.tsx signs out when crmMe answers null.
    assert.equal(map.crmLogin(undefined, {}, {}, as('Mutation', 'crmLogin')), 'token')
    assert.equal(map.crmMe(undefined, {}, {}, as('Query', 'crmMe')), null)
  })

  it('leaves a CRM session, and a signed-in admin, to the resolver and its own requireCrmUser', () => {
    assert.equal(map.crmUsers(undefined, {}, crm, as('Query', 'crmUsers')), 'ran')
    assert.equal(map.crmCreateUser(undefined, {}, admin, as('Mutation', 'crmCreateUser')), 'ran')
  })

  it("answers in words the CRM app signs out on only when it holds a token", () => {
    // crm/src/lib/apollo.ts: /unauthor|authentication required/i, then signOut() only if a token is stored.
    assert.match(CRM_SIGN_IN_REQUIRED_MESSAGE, /unauthor/i)
  })
})

describe('an admin who must change its password may do only that', () => {
  const map = guardAdminSurface({
    usersPage: () => 'ran',
    changeAdminPassword: async () => ({ success: false, message: 'Current password is incorrect' }),
    logout: () => 'bye',
  })

  it('refuses everything else with a message that is neither "session ended" nor a permission error', () => {
    assert.throws(() => map.usersPage(undefined, {}, mustChangePassword, as('Query', 'usersPage')), /Password change required/)
    assert.doesNotMatch(PASSWORD_CHANGE_REQUIRED_MESSAGE, /token invalid|session invalid|token expired|authentication required|not authenticated/i)
    assert.doesNotMatch(PASSWORD_CHANGE_REQUIRED_MESSAGE, /insufficient permissions|permission denied|not allowed/i)
  })

  it('lets the password change and sign-out through', async () => {
    const out = await map.changeAdminPassword(undefined, {}, mustChangePassword, as('Mutation', 'changeAdminPassword'))
    assert.deepEqual(out, { success: false, message: 'Current password is incorrect' })
    assert.equal(map.logout(undefined, {}, mustChangePassword, as('Mutation', 'logout')), 'bye')
  })
})

describe('an agent is refused the admin-only reads its flat grants would open', () => {
  const names = Object.keys(AGENT_EXCLUDED_OPERATIONS)
  const map = guardAdminSurface(Object.fromEntries([...names, 'matkas'].map((n) => [n, () => 'ran'])))

  it('lists the reads SCO-05 measured', () => {
    for (const n of ['matka', 'matkasExportCSV', 'matkaDefaultRates', 'snapshotRuns', 'snapshotPgBossOverview', 'sportsResultStats', 'casinoVendorsWithSettings', 'movePlayerToAgentPreCheck']) {
      assert.ok(names.includes(n), `${n} is not on the agent exclusion list`)
    }
  })

  it('refuses an agent on every one of them, before the resolver runs', () => {
    for (const n of names) {
      assert.throws(() => (map as any)[n](undefined, {}, agent, as('Query', n)), /not available to agents/, n)
    }
  })

  it('leaves the admin who holds the same flats alone, and the agent its own reads', () => {
    for (const n of names) assert.equal((map as any)[n](undefined, {}, admin, as('Query', n)), 'ran', n)
    // `matkas` lists markets for agent screens too, which is why matka.management:view could not simply be denied.
    assert.equal((map as any).matkas(undefined, {}, agent, as('Query', 'matkas')), 'ran')
  })
})
