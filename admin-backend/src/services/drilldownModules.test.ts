/**
 * Which module switch decides a dashboard drilldown (owner, 2026-12-10). No database.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { drilldownModules, drilldownRefusal } from './drilldownModules.js'

describe('drilldownModules', () => {
  it('names the module of a product-specific bets list', () => {
    assert.deepEqual(drilldownModules('bets', 'sport:4'), ['sports'])
    assert.deepEqual(drilldownModules('bets', 'event:123'), ['sports'])
    assert.deepEqual(drilldownModules('bets', 'unmatched'), ['sports'])
    assert.deepEqual(drilldownModules('bets', 'stale'), ['sports'])
    assert.deepEqual(drilldownModules('bets', 'stuck'), ['casino'])
    assert.deepEqual(drilldownModules('bets', 'overdue'), ['matka'])
    assert.deepEqual(drilldownModules('bets', 'product:matka'), ['matka'])
    assert.deepEqual(drilldownModules('bets', 'draw:9:2026-12-10:open'), ['matka'])
  })

  it('leaves the mixed bets lists to the product filter', () => {
    assert.deepEqual(drilldownModules('bets', ''), [])
    assert.deepEqual(drilldownModules('bets', 'open'), [])
    assert.deepEqual(drilldownModules('bets', 'exposure'), [])
    assert.deepEqual(drilldownModules('bets', 'mins:60'), [])
  })

  it('names the agents and bonuses kinds', () => {
    for (const kind of ['agents', 'agent_players', 'agent_commission', 'chip_moves', 'settlements', 'credit_players']) {
      assert.deepEqual(drilldownModules(kind, ''), ['agents'], kind)
    }
    assert.deepEqual(drilldownModules('bonus_awards', ''), ['bonuses'])
    assert.deepEqual(drilldownModules('bonus_paid', ''), ['bonuses'])
  })

  it('leaves money and player kinds, and the revenue totals, alone', () => {
    for (const kind of ['deposits', 'withdrawals', 'players', 'ggr_players', 'turnover_players', 'gross_revenue', 'net_ggr', 'wallet_balances']) {
      assert.deepEqual(drilldownModules(kind, ''), [], kind)
    }
  })
})

describe('drilldownRefusal', () => {
  it('words the first off module the kind needs', () => {
    assert.equal(drilldownRefusal('bets', 'stuck', ['casino']), 'Casino is switched off for this site.')
    assert.equal(drilldownRefusal('chip_moves', '', ['agents', 'casino']), 'Agents are switched off for this site.')
  })

  it('has nothing to say when the module is on', () => {
    assert.equal(drilldownRefusal('bets', 'stuck', ['matka']), null)
    assert.equal(drilldownRefusal('bets', 'open', ['casino']), null)
    assert.equal(drilldownRefusal('bonus_awards', '', undefined), null)
  })
})

describe('getDashboardDrilldown refuses before reading anything', () => {
  it('a kind of a switched-off module', async () => {
    const { getDashboardDrilldown } = await import('./dashboardDrilldownService.js')
    await assert.rejects(getDashboardDrilldown({ tenant: 'wl', modulesOff: ['casino'] }, { kind: 'bets', arg: 'stuck' }), { message: 'Casino is switched off for this site.' })
    await assert.rejects(getDashboardDrilldown({ tenant: 'wl', modulesOff: ['agents'] }, { kind: 'chip_moves' }), { message: 'Agents are switched off for this site.' })
    await assert.rejects(getDashboardDrilldown({ tenant: 'wl', modulesOff: ['bonuses'] }, { kind: 'bonus_paid' }), { message: 'Bonuses are switched off for this site.' })
  })
})

describe('the GGR Breakdown card\'s lists (owner 2026-12-19): ggr_bets / ggr_wins, arg = the product', () => {
  it('belong to the product\'s module', () => {
    for (const kind of ['ggr_bets', 'ggr_wins']) {
      assert.deepEqual(drilldownModules(kind, 'sports'), ['sports'], kind)
      assert.deepEqual(drilldownModules(kind, 'casino'), ['casino'], kind)
      assert.deepEqual(drilldownModules(kind, 'matka'), ['matka'], kind)
    }
  })

  it('are refused for a switched-off product, and for a product that is not one, before reading anything', async () => {
    const { getDashboardDrilldown } = await import('./dashboardDrilldownService.js')
    await assert.rejects(getDashboardDrilldown({ tenant: 'wl', modulesOff: ['matka'] }, { kind: 'ggr_wins', arg: 'matka' }), { message: 'Matka is switched off for this site.' })
    await assert.rejects(getDashboardDrilldown({ tenant: 'wl' }, { kind: 'ggr_bets', arg: 'poker' }), { message: /ggr_bets needs a product/ })
    await assert.rejects(getDashboardDrilldown({ tenant: 'wl' }, { kind: 'ggr_wins' }), { message: /ggr_wins needs a product/ })
  })
})
