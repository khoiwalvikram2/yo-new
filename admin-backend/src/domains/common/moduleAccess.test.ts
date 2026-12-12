/**
 * A whitelabel's module switches as they bind its own staff and agents in the admin (owner, 2026-12-10).
 *
 * No database: the switches are read through an injected loader, and the context rule is pure.
 */
import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { MODULES_OFF_DOMAIN, withModulesOff } from '@shared/access/adminModules.js'
import { hasPermission, requirePermission, requireReadPermission, hasAgentPermission, SESSION_ENDED_MESSAGE } from './auth.js'
import {
  getModulesOff,
  invalidateModulesOff,
  setModulesOffLoaderForTests,
  applyModuleSwitches,
  isExemptFromModuleSwitches,
  assertModuleOn,
  moduleOffMessage,
  addedOffProducts,
  keepHeldOffProducts,
  guardModuleMap,
  referralLinkSwitchedOff,
  ignoringAgentsSwitch,
  rowsOfProductsOn,
} from './moduleAccess.js'

describe('getModulesOff', () => {
  let reads: string[] = []
  let flags: Record<string, Record<string, boolean | null>> = {}
  beforeEach(() => {
    reads = []
    flags = { wl: { casinoEnabled: false, agentsEnabled: false, sportsEnabled: true } }
    invalidateModulesOff()
    setModulesOffLoaderForTests(async (tenant) => {
      reads.push(tenant)
      return flags[tenant] ?? null
    })
  })
  afterEach(() => {
    setModulesOffLoaderForTests(null)
    invalidateModulesOff()
  })

  it('names the modules switched off; a missing switch is on', async () => {
    assert.deepEqual(await getModulesOff('wl'), ['casino', 'agents'])
    assert.deepEqual(await getModulesOff('other'), [])
  })

  it('reads a tenant once within the cache window', async () => {
    await getModulesOff('wl')
    await getModulesOff('wl')
    await Promise.all([getModulesOff('wl'), getModulesOff('wl')])
    assert.deepEqual(reads, ['wl'])
  })

  it('reads again after the tenant is invalidated, and only that tenant', async () => {
    await getModulesOff('wl')
    await getModulesOff('other')
    flags.wl = { casinoEnabled: true }
    invalidateModulesOff('wl')
    assert.deepEqual(await getModulesOff('wl'), [])
    await getModulesOff('other')
    assert.deepEqual(reads, ['wl', 'other', 'wl'])
  })

  it('does not cache a failed read and does not shut modules on it', async () => {
    let fail = true
    setModulesOffLoaderForTests(async () => {
      if (fail) throw new Error('db down')
      return { matkaEnabled: false }
    })
    assert.deepEqual(await getModulesOff('wl'), [])
    fail = false
    assert.deepEqual(await getModulesOff('wl'), ['matka'])
  })
})

describe('hasPermission with modules off', () => {
  const marked = [
    { domain: 'casino', actions: ['*'] },
    { domain: 'players', actions: ['*'] },
    { domain: 'all', actions: ['*'] },
    { domain: MODULES_OFF_DOMAIN, actions: ['casino', 'agents'] },
  ]

  it('refuses a domain of an off module, even beside all:*', () => {
    assert.equal(hasPermission(marked, 'casino', 'read'), false)
    assert.equal(hasPermission(marked, 'casino.games', 'view'), false)
    assert.equal(hasPermission(marked, 'reporting.casino', 'view'), false)
    assert.equal(hasPermission(marked, 'agents.list', 'view'), false)
    assert.equal(hasPermission(marked, 'chips', 'write'), false)
    assert.equal(hasPermission(marked, 'players.credit', 'update'), false)
  })

  it('leaves every other domain as it was', () => {
    assert.equal(hasPermission(marked, 'players', 'view'), true)
    assert.equal(hasPermission(marked, 'sports.events', 'view'), true)
    assert.equal(hasPermission(marked, 'all', '*'), true)
  })

  it('makes the require helpers refuse too', () => {
    const ctx = { user: { sub: '9', type: 'admin', roles: ['Whitelabel Admin'] }, permissions: marked }
    assert.throws(() => requirePermission(ctx, 'casino.games', 'update'), /Forbidden/)
    assert.throws(() => requireReadPermission(ctx, 'casino.games', 'view'), /Forbidden/)
    assert.doesNotThrow(() => requireReadPermission(ctx, 'players.list', 'view'))
  })

  it('refuses through hasAgentPermission as well', () => {
    const agentPerms = [{ domain: 'casino', actions: ['read'] }, { domain: MODULES_OFF_DOMAIN, actions: ['casino'] }]
    assert.equal(hasAgentPermission(agentPerms, 'casino', 'read'), false)
  })

  it('never grants anything through the marker itself', () => {
    assert.equal(hasPermission(marked, MODULES_OFF_DOMAIN, 'casino'), false)
    assert.equal(hasPermission([{ domain: MODULES_OFF_DOMAIN, actions: ['*'] }], MODULES_OFF_DOMAIN, '*'), false)
  })
})

describe('applyModuleSwitches (the GraphQL context)', () => {
  const adminCtx = () => ({
    user: { sub: '7', type: 'admin' as const, roles: ['Whitelabel Admin'], name: 'wl' },
    permissions: [{ domain: 'casino', actions: ['read'] }, { domain: 'players', actions: ['view'] }],
    tenant: 'wl',
  })
  const agentCtx = () => ({
    user: {
      sub: 'a1',
      type: 'agent' as const,
      agentId: 'a1',
      roles: [] as string[],
      name: 'ag',
      agentAllowedDomains: ['sports', 'casino', 'matka'],
    },
    permissions: [{ domain: 'casino', actions: ['read'] }],
    tenant: 'wl',
  })

  it('marks a whitelabel admin\'s permissions and names the modules on the context', () => {
    const ctx = applyModuleSwitches(adminCtx(), ['casino'])
    assert.deepEqual(ctx.modulesOff, ['casino'])
    assert.equal(hasPermission(ctx.permissions, 'casino', 'read'), false)
    assert.equal(hasPermission(ctx.permissions, 'players', 'view'), true)
  })

  it('leaves a Super Admin alone, by role name or by all:*', () => {
    const byName = applyModuleSwitches({ ...adminCtx(), user: { ...adminCtx().user, roles: ['Super Admin'] } }, ['casino'])
    assert.deepEqual(byName.modulesOff, [])
    assert.equal(hasPermission(byName.permissions, 'casino', 'read'), true)
    const byPerm = applyModuleSwitches({ ...adminCtx(), permissions: [{ domain: 'all', actions: ['*'] }] }, ['casino'])
    assert.deepEqual(byPerm.modulesOff, [])
    assert.equal(hasPermission(byPerm.permissions, 'casino.games', 'view'), true)
  })

  it('leaves a CRM caller alone', () => {
    const crm = { crmUser: { id: 'c1' }, permissions: [{ domain: 'crm.players', actions: ['view'] }], tenant: 'wl' }
    const ctx = applyModuleSwitches(crm, ['casino', 'agents'])
    assert.deepEqual(ctx.modulesOff, [])
    assert.deepEqual(ctx.permissions, crm.permissions)
    assert.equal(isExemptFromModuleSwitches(crm), true)
  })

  it('does not hand an agent its off products', () => {
    const ctx = applyModuleSwitches(agentCtx(), ['casino'])
    assert.deepEqual(ctx.user?.agentAllowedDomains, ['sports', 'matka'])
    assert.equal(hasPermission(ctx.permissions, 'casino', 'read'), false)
  })

  it('ends an agent session while agents are off', () => {
    const ctx = applyModuleSwitches(agentCtx(), ['agents'])
    assert.equal(ctx.user, undefined)
    assert.equal(ctx.permissions, undefined)
    assert.deepEqual(ctx.authRejected, { reason: 'session_ended', message: SESSION_ENDED_MESSAGE })
  })

  it('changes nothing when every module is on', () => {
    const base = adminCtx()
    const ctx = applyModuleSwitches(base, [])
    assert.deepEqual(ctx.permissions, base.permissions)
    assert.deepEqual(ctx.modulesOff, [])
  })

  it('does not touch an anonymous caller', () => {
    const ctx = applyModuleSwitches({ tenant: 'wl' } as any, ['casino'])
    assert.equal(ctx.user, undefined)
    assert.deepEqual(ctx.modulesOff, [])
  })
})

describe('assertModuleOn', () => {
  it('refuses with the module\'s own sentence', () => {
    assert.throws(() => assertModuleOn({ modulesOff: ['referrals'] }, 'referrals'), { message: 'Referrals are switched off for this site.' })
    assert.throws(() => assertModuleOn({ modulesOff: ['agents'] }, 'agents'), { message: 'Agents are switched off for this site.' })
    assert.doesNotThrow(() => assertModuleOn({ modulesOff: ['casino'] }, 'agents'))
    assert.doesNotThrow(() => assertModuleOn({}, 'agents'))
  })

  it('words each module', () => {
    assert.equal(moduleOffMessage('casino'), 'Casino is switched off for this site.')
    assert.equal(moduleOffMessage('bonuses'), 'Bonuses are switched off for this site.')
    assert.equal(moduleOffMessage('registration'), 'Registration is switched off for this site.')
  })
})

describe('guardModuleMap', () => {
  const map = guardModuleMap({ a: (_p: unknown, args: { x: number }) => args.x + 1, version: 3 }, 'agents')

  it('refuses every field while the module is off for the caller', () => {
    assert.throws(() => (map.a as any)(null, { x: 1 }, { modulesOff: ['agents'] }, {}), { message: 'Agents are switched off for this site.' })
  })

  it('runs the field otherwise, and leaves non-functions alone', () => {
    assert.equal((map.a as any)(null, { x: 1 }, { modulesOff: ['casino'] }, {}), 2)
    assert.equal((map.a as any)(null, { x: 1 }, {}, {}), 2)
    assert.equal(map.version, 3)
  })
})

describe('addedOffProducts (agent allowed domains)', () => {
  it('names an off product that is being added', () => {
    assert.deepEqual(addedOffProducts(['sports', 'casino'], ['sports'], ['casino']), ['casino'])
    assert.deepEqual(addedOffProducts(['SPORTS', 'CASINO'], null, ['casino']), ['casino'])
  })

  it('keeps an off product the agent already has', () => {
    assert.deepEqual(addedOffProducts(['sports', 'casino'], ['sports', 'casino'], ['casino']), [])
    assert.deepEqual(addedOffProducts(['casino'], ['CASINO'], ['casino']), [])
  })

  it('ignores products that are on', () => {
    assert.deepEqual(addedOffProducts(['sports', 'matka'], [], ['casino']), [])
  })
})

describe('keepHeldOffProducts (agent allowed domains)', () => {
  it('puts back an off product the agent holds when the panel left it out', () => {
    assert.deepEqual(keepHeldOffProducts(['sports'], ['sports', 'casino'], ['casino']), ['sports', 'casino'])
  })

  it('leaves the list alone when it already carries the product, or nothing is off', () => {
    assert.deepEqual(keepHeldOffProducts(['sports', 'casino'], ['sports', 'casino'], ['casino']), ['sports', 'casino'])
    assert.deepEqual(keepHeldOffProducts(['sports'], ['sports', 'casino'], []), ['sports'])
  })

  it('still lets an on product be removed', () => {
    assert.deepEqual(keepHeldOffProducts([], ['sports', 'casino'], ['casino']), ['casino'])
  })
})

describe('ignoringAgentsSwitch (the whitelabel\'s own money with the platform)', () => {
  const perms = [{ domain: 'credit.management', actions: ['view'] }, { domain: 'sports', actions: ['view'] }]

  it('reads an agents-module standing as if agents were on', () => {
    const marked = withModulesOff(perms, ['agents'])
    assert.equal(hasPermission(marked, 'credit.management', 'view'), false)
    assert.equal(hasPermission(ignoringAgentsSwitch(marked), 'credit.management', 'view'), true)
  })

  it('keeps every other off module refused', () => {
    const marked = withModulesOff(perms, ['agents', 'sports'])
    const read = ignoringAgentsSwitch(marked)
    assert.equal(hasPermission(read, 'credit.management', 'view'), true)
    assert.equal(hasPermission(read, 'sports', 'view'), false)
  })

  it('grants nothing that was not held', () => {
    const read = ignoringAgentsSwitch(withModulesOff([{ domain: 'players', actions: ['view'] }], ['agents']))
    assert.equal(hasPermission(read, 'credit.management', 'view'), false)
  })

  it('tolerates a missing list', () => {
    assert.deepEqual(ignoringAgentsSwitch(undefined), [])
  })
})

describe('rowsOfProductsOn (per-product rows of a report)', () => {
  const rows = [{ domain: 'sports', ggr: 1 }, { domain: 'casino', ggr: 2 }, { domain: 'matka', ggr: 3 }]

  it('drops the rows of an off product', () => {
    assert.deepEqual(rowsOfProductsOn(rows, { modulesOff: ['sports', 'agents'] }).map((r) => r.domain), ['casino', 'matka'])
  })

  it('keeps every row for a caller with nothing off (a Super Admin)', () => {
    assert.equal(rowsOfProductsOn(rows, { modulesOff: [] }).length, 3)
    assert.equal(rowsOfProductsOn(rows, undefined).length, 3)
  })

  it('reads the product name in any case', () => {
    assert.deepEqual(rowsOfProductsOn([{ domain: 'CASINO' }], { modulesOff: ['casino'] }), [])
  })
})

describe('referralLinkSwitchedOff (the public /r link)', () => {
  it("drops a player's code while referrals are off", () => {
    assert.equal(referralLinkSwitchedOff({ userId: 5, agentId: null }, ['referrals']), true)
    assert.equal(referralLinkSwitchedOff({ userId: 5, agentId: null }, ['agents']), false)
  })

  it("drops an agent's link while agents are off, as signup does", () => {
    assert.equal(referralLinkSwitchedOff({ userId: null, agentId: 'a1' }, ['agents']), true)
    assert.equal(referralLinkSwitchedOff({ userId: null, agentId: 'a1' }, ['referrals']), false)
  })

  it('keeps every link while both are on', () => {
    assert.equal(referralLinkSwitchedOff({ userId: 5 }, []), false)
    assert.equal(referralLinkSwitchedOff({ agentId: 'a1' }, ['casino']), false)
  })
})
