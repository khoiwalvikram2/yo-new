import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { overviewGates } from './overviewGates'

const perm = (domain: string, ...actions: string[]) => ({ domain, actions })
const SUPPORT = [perm('overview.dashboard', 'view'), perm('players.list', 'view'), perm('payments.deposits', 'view'), perm('payments.withdrawals', 'view')]
const FINANCE = [perm('overview.dashboard', 'view'), perm('finance', 'read'), perm('reporting.pnl', 'view'), perm('payments.deposits', 'view'), perm('payments.withdrawals', 'view')]
const SUPER = [perm('all', '*')]

describe('overviewGates', () => {
  test('Customer Support: no revenue, cash or products; players; only the payment chips', () => {
    const g = overviewGates(SUPPORT, [], false)
    assert.equal(g.revenue, false)
    assert.equal(g.cash, false)
    assert.equal(g.products, false)
    assert.equal(g.bets, false)
    assert.equal(g.risk, false)
    assert.equal(g.players, true)
    assert.deepEqual(g.chips, { wd: true, dep: true, pa: true, sp: false, ca: false, mt: false })
  })

  test('Finance: revenue, cash and products, no players or risk', () => {
    const g = overviewGates(FINANCE, [], false)
    assert.equal(g.revenue, true)
    assert.equal(g.cash, true)
    assert.equal(g.products, true)
    assert.equal(g.players, false)
    assert.equal(g.risk, false)
    assert.equal(g.whitelabels, false)
  })

  test('a Super Admin in core mode also gets the whitelabels; in one whitelabel not', () => {
    assert.equal(overviewGates(SUPER, [], true).whitelabels, true)
    assert.equal(overviewGates(SUPER, [], false).whitelabels, false)
    assert.equal(overviewGates(SUPPORT, [], true).whitelabels, false, 'no money, no whitelabel list')
  })

  test('a switched-off module takes its block and chip with it', () => {
    const g = overviewGates(SUPER, ['agents', 'sports', 'matka'], false)
    assert.equal(g.agents, false)
    assert.equal(g.risk, false, 'no sports and no matka: nothing is at risk')
    assert.equal(g.chips.sp, false)
    assert.equal(g.chips.mt, false)
    assert.equal(g.chips.ca, true)
  })

  test('a sports operator: the stale-bets chip, risk and products through nested reporting', () => {
    const g = overviewGates([perm('sports', 'read'), perm('reporting.exposure', 'view'), perm('reporting.sports', 'view')], [], false)
    assert.equal(g.chips.sp, true)
    assert.equal(g.risk, true)
    assert.equal(g.products, true)
    assert.equal(g.revenue, false)
  })
})
