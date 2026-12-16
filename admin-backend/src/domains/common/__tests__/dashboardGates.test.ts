/**
 * The dashboard's money gate: who may see revenue and cash figures (finance:read, reporting:read or
 * reporting.pnl:view), and the helper that nulls a mixed answer's money for everyone else. No database.
 *   node --test --import tsx src/domains/common/__tests__/dashboardGates.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { canSeeDashboardBets, canSeeDashboardMoney, stripDashboardMoney } from '../dashboardGates.js'

const perms = (...pairs: Array<[string, string]>) => pairs.map(([domain, action]) => ({ domain, actions: [action] }))

describe('canSeeDashboardMoney', () => {
  it('lets finance:read, reporting:read and reporting.pnl:view see money', () => {
    assert.equal(canSeeDashboardMoney(perms(['overview.dashboard', 'view'], ['finance', 'read'])), true)
    assert.equal(canSeeDashboardMoney(perms(['overview.dashboard', 'view'], ['reporting', 'read'])), true)
    assert.equal(canSeeDashboardMoney(perms(['overview.dashboard', 'view'], ['reporting.pnl', 'view'])), true)
  })

  it('lets the Super Admin (all:*) see money', () => {
    assert.equal(canSeeDashboardMoney(perms(['all', '*'])), true)
  })

  it('refuses a role that only reaches the dashboard and the players list (Customer Support)', () => {
    assert.equal(canSeeDashboardMoney(perms(['overview.dashboard', 'view'], ['players.list', 'view'])), false)
    assert.equal(canSeeDashboardMoney(perms(['overview.dashboard', 'view'], ['payments.withdrawals', 'view'])), false)
    assert.equal(canSeeDashboardMoney([]), false)
    assert.equal(canSeeDashboardMoney(undefined), false)
  })
})

describe('stripDashboardMoney', () => {
  it('nulls the money keys and keeps the rest', () => {
    assert.deepEqual(stripDashboardMoney({ a: 1, b: 2, c: 3 }, ['a', 'b']), { a: null, b: null, c: 3 })
  })

  it('does not change the value it was given', () => {
    const value = { a: 1, c: 3 }
    stripDashboardMoney(value, ['a'])
    assert.deepEqual(value, { a: 1, c: 3 })
  })
})

describe('canSeeDashboardBets', () => {
  it('lets reporting:read or any reporting.* view see the biggest bets and top winners', () => {
    assert.equal(canSeeDashboardBets(perms(['reporting', 'read'])), true)
    assert.equal(canSeeDashboardBets(perms(['reporting.exposure', 'view'])), true)
    assert.equal(canSeeDashboardBets(perms(['all', '*'])), true)
  })

  it('refuses finance-only and support roles', () => {
    assert.equal(canSeeDashboardBets(perms(['overview.dashboard', 'view'], ['finance', 'read'])), false)
    assert.equal(canSeeDashboardBets(perms(['overview.dashboard', 'view'], ['players.list', 'view'])), false)
    assert.equal(canSeeDashboardBets(undefined), false)
  })
})
