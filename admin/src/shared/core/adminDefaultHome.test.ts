/**
 * The first page an admin lands on never belongs to a module the whitelabel switched off (owner 2026-12-10), and the
 * Bet List stays a landing page while any product's bets are open to the admin.
 */
import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'vitest'
import { getAdminDefaultHomePath } from './adminDefaultHome'
import { moduleOfPath } from './adminModules'
import { useModuleAccessStore } from './moduleAccessStore'

afterEach(() => { useModuleAccessStore.getState().setModulesOff([]) })

describe('the default home page and the module switches', () => {
  test('with everything on, the first granted page is chosen as before', () => {
    assert.equal(getAdminDefaultHomePath([{ domain: 'bonuses.list', actions: ['view'] }]), '/bonuses')
    assert.equal(getAdminDefaultHomePath([{ domain: 'sports.events', actions: ['view'] }]), '/sports/events')
  })

  test('a granted page of an off module is skipped for the next one', () => {
    useModuleAccessStore.getState().setModulesOff(['bonuses', 'sports'])
    const home = getAdminDefaultHomePath([
      { domain: 'bonuses.list', actions: ['view'] },
      { domain: 'sports.events', actions: ['view'] },
      { domain: 'audit.events', actions: ['view'] },
    ])
    assert.equal(home, '/audit/events')
  })

  test('casino bets alone open the Bet List while sports is off', () => {
    useModuleAccessStore.getState().setModulesOff(['sports'])
    assert.equal(getAdminDefaultHomePath([{ domain: 'casino.bets', actions: ['view'] }]), '/bets')
  })

  test('every product off: no Bet List landing', () => {
    useModuleAccessStore.getState().setModulesOff(['sports', 'casino', 'matka'])
    assert.equal(getAdminDefaultHomePath([{ domain: 'casino.bets', actions: ['view'] }]), '/overview')
  })

  test('whatever is off, the page chosen is never one of an off module', () => {
    const everything = [{ domain: 'all', actions: ['*'] }]
    const lists = [['sports'], ['casino'], ['matka'], ['agents'], ['bonuses'], ['referrals'], ['sports', 'casino', 'matka', 'bonuses']] as const
    for (const off of lists) {
      useModuleAccessStore.getState().setModulesOff(off)
      for (const perms of [everything, [{ domain: 'bonuses.list', actions: ['view'] }], [{ domain: 'matka.results', actions: ['view'] }]]) {
        const module = moduleOfPath(getAdminDefaultHomePath(perms))
        assert.ok(module === null || !off.includes(module as never), `${off.join(',')}: ${module}`)
      }
    }
  })
})
