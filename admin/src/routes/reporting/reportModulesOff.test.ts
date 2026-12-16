/** Owner 2026-12-10: a product switched off for the whitelabel shows in no report tab, total, column or filter. */
import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { visibleAgentOverviewDomains } from './agentOverviewReportModel'
import { agentPerfColumns, agentPerfDomainOptions } from './agentPerformanceReportModel'
import { availableExportTypes, exportTypeById } from './exportsPageModel'
import { exposureKpiSkips, visibleExposureDomains } from './exposurePageModel'
import { playerActivitySkips, visiblePlayerActivityDomains } from './playerActivityReportModel'
import { profitabilitySkips, visibleProfitabilityDomains } from './playerProfitabilityModel'
import { pnlKpiSkips, visiblePnlDomains } from './pnlPageModel'

describe('report domain tabs leave out products that are off', () => {
  test('P&L tabs and totals', () => {
    assert.deepEqual(visiblePnlDomains(false, null, ['casino']), ['all', 'sports', 'matka'])
    assert.deepEqual(visiblePnlDomains(true, ['sports', 'casino'], ['casino']), ['all', 'sports'])
    assert.deepEqual(pnlKpiSkips(false, false, null, ['matka']), { sports: false, casino: false, matka: true })
    assert.deepEqual(pnlKpiSkips(false, true, ['sports'], ['casino']), { sports: false, casino: true, matka: true })
  })

  test('Exposure tabs and totals (sports and matka only)', () => {
    assert.deepEqual(visibleExposureDomains(false, null, []), ['all', 'sports', 'matka'])
    assert.deepEqual(visibleExposureDomains(false, null, ['sports']), ['all', 'matka'])
    assert.deepEqual(visibleExposureDomains(true, ['sports', 'matka'], ['matka']), ['all', 'sports'])
    assert.deepEqual(exposureKpiSkips('all', false, null, ['matka']), { sportsSkipped: false, matkaSkipped: true })
    assert.deepEqual(exposureKpiSkips('all', false, null, ['sports']), { sportsSkipped: true, matkaSkipped: false })
  })

  test('Agent Overview and Agent Performance', () => {
    assert.deepEqual(visibleAgentOverviewDomains(false, null, ['sports']), ['all', 'casino', 'matka'])
    assert.deepEqual(agentPerfDomainOptions(false, ['sports', 'casino', 'matka'], ['casino']), ['all', 'sports', 'matka'])
    const keys = agentPerfColumns('agent', true, 'CREDIT', ['casino']).map((c) => c.key)
    assert.equal(keys.includes('casinoCut'), false)
    assert.equal(keys.includes('sportsCut'), true)
    assert.equal(keys.includes('matkaCut'), true)
  })

  test('Player Activity and Player Profitability ask nothing of an off product', () => {
    assert.deepEqual(visiblePlayerActivityDomains(false, ['sports', 'casino', 'matka'], ['matka']), ['all', 'sports', 'casino'])
    assert.deepEqual(playerActivitySkips('all', false, ['sports', 'casino', 'matka'], ['matka']), {
      skipSports: false, skipCasino: false, skipMatka: true,
    })
    assert.deepEqual(visibleProfitabilityDomains(false, ['sports', 'casino', 'matka'], ['sports']), ['all', 'casino', 'matka'])
    assert.deepEqual(profitabilitySkips('all', false, ['sports', 'casino', 'matka'], ['sports']), {
      skipSports: true, skipCasino: false, skipMatka: false,
    })
    assert.deepEqual(profitabilitySkips('casino', true, ['casino'], []), { skipSports: true, skipCasino: false, skipMatka: true })
    assert.deepEqual(profitabilitySkips('all', true, ['casino'], []), { skipSports: true, skipCasino: false, skipMatka: true })
  })
})

describe('Export Center', () => {
  const admin = { roles: ['Super Admin', 'Admin', 'Whitelabel Admin'], isAgent: false, allowedDomains: [], search: '' }

  test('types owned by an off module are not offered', () => {
    const ids = (off: Parameters<typeof availableExportTypes>[0]['off']) => availableExportTypes({ ...admin, off }).map((t) => t.id)
    const all = ids([])
    assert.ok(all.includes('sports-bets') && all.includes('agents') && all.includes('bonus-campaigns'))
    const without = ids(['sports', 'agents', 'bonuses'])
    for (const id of ['sports-bets', 'agents', 'subagents', 'commission', 'settlement', 'bonus-campaigns']) {
      assert.equal(without.includes(id), false, `${id} is hidden`)
    }
    assert.ok(without.includes('casino-bets'))
    assert.ok(without.includes('players'))
  })

  test('domain filters lose the off products (and Agents, in the audit log filter)', () => {
    const offered = availableExportTypes({ ...admin, off: ['casino', 'agents'] })
    const options = (id: string) =>
      offered.find((t) => t.id === id)?.filters?.find((f) => f.key === 'domain')?.options?.map((o) => o.value)
    assert.deepEqual(options('ggr'), ['all', 'sports', 'matka'])
    assert.deepEqual(options('audit-logs'), ['all', 'players', 'sports', 'matka'])
    // The catalogue itself is untouched.
    assert.equal(exportTypeById('ggr')?.filters?.[0].options?.length, 4)
  })
})
