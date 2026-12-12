import { afterEach, describe, expect, it } from 'vitest'
import { moduleOfPath } from './adminModules'
import { filterProductsOn, isModuleOn, modulesOffNow, useModuleAccessStore } from './moduleAccessStore'
import { hasPermissionWithNested } from './nestedPermissionMapping'

afterEach(() => {
  useModuleAccessStore.getState().setModulesOff([])
})

describe('module access', () => {
  it('keeps the modules in the usual order and ignores repeats', () => {
    useModuleAccessStore.getState().setModulesOff(['bonuses', 'casino', 'casino'])
    expect(modulesOffNow()).toEqual(['casino', 'bonuses'])
    expect(isModuleOn('casino')).toBe(false)
    expect(isModuleOn('sports')).toBe(true)
  })

  it('refuses a permission of an off module, whatever grants it, and leaves the rest alone', () => {
    const superAdmin = [{ domain: 'all', actions: ['*'] }]
    const flat = [{ domain: 'reporting', actions: ['read'] }, { domain: 'casino', actions: ['read'] }]
    expect(hasPermissionWithNested(superAdmin, 'casino.bets', 'view')).toBe(true)
    useModuleAccessStore.getState().setModulesOff(['casino'])
    expect(hasPermissionWithNested(superAdmin, 'casino.bets', 'view')).toBe(false)
    expect(hasPermissionWithNested(flat, 'casino', 'read')).toBe(false)
    expect(hasPermissionWithNested(flat, 'reporting.casino', 'view')).toBe(false)
    expect(hasPermissionWithNested(superAdmin, 'sports.bets', 'view')).toBe(true)
  })

  it('maps admin paths to the module that owns them', () => {
    expect(moduleOfPath('/casino/vendors')).toBe('casino')
    expect(moduleOfPath('/sports-exchange/builder')).toBe('sports')
    expect(moduleOfPath('/reporting/matka')).toBe('matka')
    expect(moduleOfPath('/reporting/agents/performance')).toBe('agents')
    expect(moduleOfPath('/agents/')).toBe('agents')
    expect(moduleOfPath('/bonus-awards')).toBe('bonuses')
    // An agent's link follows the agents switch, as signup through it does (owner 2026-12-12).
    expect(moduleOfPath('/agent/referral')).toBe('agents')
    expect(moduleOfPath('/agent')).toBe(null)
    expect(moduleOfPath('/bets')).toBe(null)
    expect(moduleOfPath('/reporting/pnl')).toBe(null)
    expect(moduleOfPath('/casinoX')).toBe(null)
  })

  it('filters product lists in any case', () => {
    expect(filterProductsOn(['SPORTS', 'casino', 'Matka'], ['matka'])).toEqual(['SPORTS', 'casino'])
  })
})
