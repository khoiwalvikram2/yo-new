/**
 * Who may hand out, and take away, a whitelabel's administrator role on the Support Admins screen.
 *
 * Owner 2026-12-18: a Super Admin, and a Whitelabel Admin of the same site, may give the Whitelabel Admin role
 * (a second administrator with the same power); only a Super Admin removes one. The Super Admin role is never
 * handed out here, and every other role keeps the delegation rule (nothing over the permission system itself).
 *
 * The decisions are pure and tested here without a database:
 *
 *   node --test --import tsx src/domains/rbac/__tests__/supportAdminDelegation.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isWhitelabelAdminRole } from '@src/domains/common/roleNames.js'
import { delegatedRoleRefusal, listedAsSupportAdmin } from '../services/rbacService.js'

const role = (name: string, permissions: Array<{ domain: string; action: string }> = [], isWhitelabelAdmin = false) => ({
  name,
  isWhitelabelAdmin,
  permissions,
})

const WL_ROLE = role('Whitelabel Admin', [{ domain: 'roles', action: 'assign' }, { domain: 'players', action: 'read' }], true)
const LEGACY_WL_ROLE = role('Whitelabel Admin', [{ domain: 'roles', action: 'assign' }])
const SUPER_ROLE = role('Super Admin', [{ domain: 'all', action: '*' }])
const NO_STANDING = { superAdmin: false, holdsRole: false }
const SUPER = { superAdmin: true, holdsRole: false }
const PEER = { superAdmin: false, holdsRole: true }

describe('isWhitelabelAdminRole', () => {
  it('is the flagged role, whatever it is called', () => {
    assert.equal(isWhitelabelAdminRole({ name: 'Site Owner', isWhitelabelAdmin: true }), true)
  })

  it('is the role named as one where the flag was never set (tenants made before 2026-12-17)', () => {
    for (const name of ['Whitelabel Admin', 'whitelabel admin', ' WL Admin ', 'whitelabel_admin']) {
      assert.equal(isWhitelabelAdminRole({ name, isWhitelabelAdmin: false }), true, name)
    }
  })

  it('is not any other role that merely mentions whitelabel, nor a Super Admin', () => {
    for (const name of ['My Whitelabel Team', 'Finance Manager', 'Super Admin', 'super_admin']) {
      assert.equal(isWhitelabelAdminRole({ name, isWhitelabelAdmin: false }), false, name)
    }
    assert.equal(isWhitelabelAdminRole({ name: 'Super Admin', isWhitelabelAdmin: true }), false, 'a Super Admin name never counts')
  })
})

describe('delegatedRoleRefusal: the Whitelabel Admin role', () => {
  it('a Super Admin may give it', () => {
    assert.equal(delegatedRoleRefusal(WL_ROLE, SUPER, 'grant'), null)
    assert.equal(delegatedRoleRefusal(LEGACY_WL_ROLE, SUPER, 'grant'), null)
  })

  it('a Whitelabel Admin holding that very role may give it, though it carries roles permissions', () => {
    assert.equal(delegatedRoleRefusal(WL_ROLE, PEER, 'grant'), null)
  })

  it('anyone else may not', () => {
    assert.equal(
      delegatedRoleRefusal(WL_ROLE, NO_STANDING, 'grant'),
      'Only a Super Admin or a Whitelabel Admin can give the Whitelabel Admin role.',
    )
  })

  it('only a Super Admin removes a holder of it', () => {
    assert.equal(delegatedRoleRefusal(WL_ROLE, SUPER, 'remove'), null)
    for (const actor of [PEER, NO_STANDING]) {
      assert.equal(delegatedRoleRefusal(WL_ROLE, actor, 'remove'), 'Only a Super Admin can remove a Whitelabel Admin.')
    }
  })
})

describe('delegatedRoleRefusal: every other role keeps the delegation rule', () => {
  const PRIVILEGED = 'Cannot assign privileged platform roles (e.g. Whitelabel Admin, Super Admin) in this flow.'

  it('never the Super Admin role, not even for a Super Admin', () => {
    for (const actor of [SUPER, PEER, NO_STANDING]) {
      assert.equal(delegatedRoleRefusal(SUPER_ROLE, actor, 'grant'), PRIVILEGED)
    }
  })

  it('never another role named as an administrator', () => {
    assert.equal(delegatedRoleRefusal(role('My Whitelabel Team'), SUPER, 'grant'), PRIVILEGED)
  })

  it('never a role over the permission system itself', () => {
    assert.equal(delegatedRoleRefusal(role('Everything', [{ domain: 'all', action: '*' }]), SUPER, 'grant'), 'Cannot delegate a role holding "all:*".')
    assert.equal(
      delegatedRoleRefusal(role('Role Editor', [{ domain: 'security.roles', action: 'create' }]), PEER, 'grant'),
      'Cannot delegate a role holding "security.roles:create": delegated roles may not carry permissions over the permission system itself.',
    )
    assert.match(String(delegatedRoleRefusal(role('Legacy', [{ domain: 'roles', action: 'read' }]), SUPER, 'remove')), /roles:read/)
  })

  it('an ordinary role passes', () => {
    assert.equal(delegatedRoleRefusal(role('Finance Manager', [{ domain: 'finance', action: 'read' }]), NO_STANDING, 'grant'), null)
  })
})

describe('listedAsSupportAdmin', () => {
  it('lists Whitelabel Admins and staff, never a Super Admin', () => {
    assert.equal(listedAsSupportAdmin([{ name: 'Whitelabel Admin' }]), true)
    assert.equal(listedAsSupportAdmin([{ name: 'Finance Manager' }]), true)
    assert.equal(listedAsSupportAdmin([{ name: 'Finance Manager' }, { name: 'Super Admin' }]), false)
  })
})
