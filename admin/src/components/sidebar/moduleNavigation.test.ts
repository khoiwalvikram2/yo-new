/**
 * Owner 2026-12-10: a module a whitelabel switches off (sports, casino, matka, agents, referrals, bonuses) is gone from
 * that whitelabel's admin and agent menus, the links granted by role or forced in (Chips, Settlements, Security's
 * Agents re-add) included. The mixed groups (Bet List, Domain Reports) stay while any product is on, without the
 * children of the products that are off. A Super Admin's store is always empty, so nothing here limits one.
 */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { navigationData } from './navigationData'
import { getAgentNavigation, getNavigationForUser, type AgentAccount } from '@/shared/core/navigationUtils'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import type { AdminModule } from '@/shared/core/adminModules'
import { bundlesOn } from '@/modules/marketing/marketingModules'
import { toShellSections } from '@/shell/panelRows'
import type { NavigationSection } from './navigationData'

const ui = vi.hoisted(() => ({ directorMode: 'core' as 'core' | 'whitelabel' }))
vi.mock('@/shared/core/uiStore', () => ({ useUIStore: { getState: () => ui } }))

type Perm = { domain: string; actions: string[] }

function off(...modules: AdminModule[]) {
  useModuleAccessStore.getState().setModulesOff(modules)
}

function destinations(navigation: Record<string, NavigationSection>): string[] {
  return toShellSections(navigation).flatMap((section) => section.rows.map((row) => row.to))
}

function adminDestinations(permissions: Perm[], roles: string[]): string[] {
  return destinations(getNavigationForUser(navigationData, permissions, roles))
}

/** The Whitelabel Admin role holds no permission rows: getNavigationForUser gives it its default flat grants. */
const wlAdmin = () => adminDestinations([], ['Whitelabel Admin'])

const startsWithAny = (list: string[], prefixes: string[]) => list.filter((to) => prefixes.some((p) => to === p || to.startsWith(`${p}/`)))

beforeEach(() => { ui.directorMode = 'core' })
afterEach(() => { useModuleAccessStore.getState().setModulesOff([]) })

describe('the admin menu without the modules a whitelabel switched off', () => {
  test('with every module on, a Whitelabel Admin sees each product, agents, chips, settlements, bonuses and referrals', () => {
    const all = wlAdmin()
    for (const to of ['/casino/live', '/matka/results', '/bets', '/reporting/sports', '/reporting/casino', '/reporting/matka', '/agents', '/credit', '/settlement', '/bonuses', '/bonus-awards', '/referrals']) {
      assert.ok(all.includes(to), `${to} missing: ${all.join(' ')}`)
    }
  })

  test('casino off: no casino page or report; Bet List and the other domain reports stay', () => {
    off('casino')
    const all = wlAdmin()
    assert.deepEqual(startsWithAny(all, ['/casino', '/reporting/casino']), [])
    assert.ok(all.includes('/bets'))
    assert.ok(all.includes('/reporting/sports'))
    assert.ok(all.includes('/reporting/matka'))
  })

  test('sports off: Bet List and Domain Reports stay for casino and matka (their gate was sports-only)', () => {
    off('sports')
    const all = wlAdmin()
    assert.deepEqual(startsWithAny(all, ['/sports', '/sports-exchange', '/reporting/sports']), [])
    assert.ok(all.includes('/bets'), 'Bet List vanished with sports')
    assert.ok(all.includes('/reporting/casino'), 'Domain Reports vanished with sports')
    assert.ok(all.includes('/reporting/matka'))
  })

  test('a staff role with casino bets only keeps the Bet List when sports is off', () => {
    off('sports')
    const all = adminDestinations([{ domain: 'casino.bets', actions: ['view'] }], ['Operator'])
    assert.ok(all.includes('/bets'), all.join(' '))
  })

  test('every product off: no Bet List and no Domain Reports', () => {
    off('sports', 'casino', 'matka')
    const all = wlAdmin()
    assert.equal(all.includes('/bets'), false)
    assert.deepEqual(startsWithAny(all, ['/reporting/sports', '/reporting/casino', '/reporting/matka', '/reporting/domain']), [])
  })

  test('agents off: no agent page, Chips, Settlements or agent report, whoever grants them', () => {
    off('agents')
    const agentPaths = ['/agents', '/agent', '/credit', '/settlement', '/commission', '/reporting/agents', '/reporting/agent-overview']
    assert.deepEqual(startsWithAny(wlAdmin(), agentPaths), [], 'Whitelabel Admin')
    const financeManager = [
      { domain: 'credit.management', actions: ['view'] },
      { domain: 'settlements.center', actions: ['view'] },
      { domain: 'payments.deposits', actions: ['view'] },
    ]
    const fm = adminDestinations(financeManager, ['Finance Manager'])
    assert.deepEqual(startsWithAny(fm, agentPaths), [], 'Finance Manager')
    assert.ok(fm.includes('/payments/deposits'), 'the rest of Finance stays')
  })

  test('agents off: Super Admin in whitelabel view (an empty store) still sees them', () => {
    ui.directorMode = 'whitelabel'
    const all = adminDestinations([{ domain: 'all', actions: ['*'] }], ['Super Admin'])
    assert.ok(all.includes('/agents'))
    assert.ok(all.includes('/credit'))
  })

  test('bonuses off: no Bonuses and no Bonus cards', () => {
    off('bonuses')
    assert.deepEqual(startsWithAny(wlAdmin(), ['/bonuses', '/bonus-awards']), [])
  })

  test('referrals off: no Referrals', () => {
    off('referrals')
    assert.deepEqual(startsWithAny(wlAdmin(), ['/referrals']), [])
  })

  test('the Bundles row follows its pages: bonuses and any product on, not casino alone', () => {
    const cases: AdminModule[][] = [[], ['casino'], ['casino', 'matka'], ['sports', 'casino', 'matka'], ['bonuses']]
    for (const modules of cases) {
      off(...modules)
      assert.equal(wlAdmin().includes('/bonuses/bundles'), bundlesOn(modules), `off: ${modules.join(',') || 'none'}`)
    }
  })

  test('a module passed in explicitly is honoured the same way', () => {
    const all = destinations(getNavigationForUser(navigationData, [], ['Whitelabel Admin'], ['bonuses']))
    assert.deepEqual(startsWithAny(all, ['/bonuses', '/bonus-awards']), [])
  })

  test('a group whose own page belongs to an off product opens on a child still shown', () => {
    off('sports')
    const nav = getNavigationForUser(navigationData, [], ['Whitelabel Admin'])
    const reporting = nav.reporting
    const domainReports = reporting && 'items' in reporting ? reporting.items.find((item) => item.key === 'domain-reports') : undefined
    assert.ok(domainReports)
    assert.equal(domainReports.to, '/reporting/casino')
  })
})

describe('the agent menu without the modules a whitelabel switched off', () => {
  const agent = (schemeType: AgentAccount['schemeType']): AgentAccount => ({
    id: 'agent-modules-test', schemeType, allowedDomains: ['sports', 'casino', 'matka'], levelIndex: 1,
  })
  const agentDestinations = (a: AgentAccount, modules?: AdminModule[]) =>
    destinations(getAgentNavigation(a, a.allowedDomains, modules))

  test('with every module on, a SHARING agent has its products, Bet List and Referrals', () => {
    const all = agentDestinations(agent('SHARING'))
    for (const to of ['/sports/events', '/casino/live', '/matka/live', '/bets', '/reporting/casino', '/agent/referral']) {
      assert.ok(all.includes(to), `${to} missing: ${all.join(' ')}`)
    }
  })

  test('a product off is removed from its allowed domains, live page and report', () => {
    off('casino')
    const all = agentDestinations(agent('SHARING'))
    assert.deepEqual(startsWithAny(all, ['/casino', '/reporting/casino']), [])
    assert.ok(all.includes('/sports/events'))
    assert.ok(all.includes('/reporting/matka'))
  })

  // An agent's link follows the agents switch, as signup through it does (owner 2026-12-12).
  test('referrals off: the agent keeps its Referrals item (My Referral Link)', () => {
    off('referrals')
    assert.equal(agentDestinations(agent('COMMISSION')).includes('/agent/referral'), true)
  })

  test('agents off: no Referrals item', () => {
    assert.equal(agentDestinations(agent('COMMISSION'), ['agents']).includes('/agent/referral'), false)
  })

  test('every product off: no Bet List and no Domain Reports', () => {
    const all = agentDestinations(agent('SHARING'), ['sports', 'casino', 'matka'])
    assert.equal(all.includes('/bets'), false)
    assert.deepEqual(startsWithAny(all, ['/reporting/sports', '/reporting/casino', '/reporting/matka']), [])
    assert.ok(all.includes('/players'), 'the rest of the menu stays')
  })
})
