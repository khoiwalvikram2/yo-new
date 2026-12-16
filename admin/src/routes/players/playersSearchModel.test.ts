import assert from 'node:assert/strict'
import { test } from 'vitest'
import { playerQueryScope, playerTabOptions, listColumns, isCreditView, cellApplies, playerActions, playerParentTypeFor, shouldShowColumnForModules, playerListModuleView, playerExportKeyOn } from './playersSearchModel'
test('agent/admin query ownership and tabs retain the original scope contract', () => {
  assert.deepEqual(playerQueryScope('ALL', false), { parentType: undefined, onlyDirect: undefined })
  assert.deepEqual(playerQueryScope('CREDIT', false), { parentType: 'CREDIT', onlyDirect: undefined })
  assert.deepEqual(playerQueryScope('DIRECT', true), { parentType: undefined, onlyDirect: true })
  assert.deepEqual(playerQueryScope('SUB_AGENTS', true), { parentType: undefined, onlyDirect: false })
  assert.equal(playerTabOptions('COMMISSION').length, 0); assert.equal(playerTabOptions('SHARING').length, 3); assert.equal(playerTabOptions().length, 5)
  // The views read as short segmented tabs (the brief's names), the values the query sends are unchanged.
  assert.deepEqual(playerTabOptions().map(o => o.label), ['All', 'Direct', 'Sharing agent', 'Credit agent', 'Commission agent'])
  assert.deepEqual(playerTabOptions().map(o => o.value), ['ALL', 'DIRECT', 'SHARING', 'CREDIT', 'COMMISSION'])
  assert.deepEqual(playerTabOptions('CREDIT').map(o => o.label), ['All', 'Direct', 'Sub-agent'])
})
test('a list holds at most seven columns: cash views show deposits and withdrawals, credit views neither (no credit reference, owner 2026-12-13)', () => {
  const cash = ['Player', 'Status', 'Balance', 'Deposits', 'Withdrawals', 'P/L']
  const credit = ['Player', 'Status', 'Balance', 'P/L']
  for (const tab of ['ALL', 'DIRECT', 'SHARING', 'COMMISSION', 'SUB_AGENTS']) assert.deepEqual(listColumns(tab), cash, tab)
  assert.deepEqual(listColumns('CREDIT'), credit)
  // The signed-in agent's scheme outranks the tab, as before.
  assert.deepEqual(listColumns('ALL', 'CREDIT'), credit)
  assert.deepEqual(listColumns('CREDIT', 'SHARING'), cash)
  assert.deepEqual(listColumns('DIRECT', 'COMMISSION'), cash)
  assert.equal(isCreditView('CREDIT'), true); assert.equal(isCreditView('DIRECT'), false); assert.equal(isCreditView('DIRECT', 'CREDIT'), true)
  for (const columns of [cash, credit]) assert.ok(columns.length + 1 <= 7, 'with the row menu, seven at most')
})
test('a cell whose figure the player type lacks shows a dash', () => {
  assert.equal(cellApplies('Deposits', 'REGULAR'), true)
  assert.equal(cellApplies('Withdrawals', 'COMMISSION_AGENT_PLAYER'), true)
  assert.equal(cellApplies('Deposits', 'WHITELABEL_CREDIT'), false)
  assert.equal(cellApplies('Withdrawals', 'AGENT_CREDIT'), false)
  assert.equal(cellApplies('Balance', 'WHITELABEL_CREDIT'), true)
  assert.equal(cellApplies('P/L', 'SHARING_AGENT_PLAYER'), true)
  assert.equal(cellApplies('Deposits', undefined), true)
})
test('row actions keep today\'s rules: wallet or chips, bonus and remark for admins only', () => {
  const admin = { isAgent: false, canGrantSpecialBonus: true, chipsOn: true }
  assert.deepEqual(playerActions({ playerType: 'REGULAR', bonusAllowed: true }, admin), { adjustBalance: true, chips: false, specialBonus: true, remark: true })
  // A credit player moves chips, never a cash adjustment or a bonus (the server refuses both).
  assert.deepEqual(playerActions({ playerType: 'WHITELABEL_CREDIT', bonusAllowed: true }, admin), { adjustBalance: false, chips: true, specialBonus: false, remark: true })
  assert.equal(playerActions({ playerType: 'REGULAR', bonusAllowed: false }, admin).specialBonus, false)
  assert.equal(playerActions({ playerType: 'REGULAR', bonusAllowed: true }, { ...admin, canGrantSpecialBonus: false }).specialBonus, false)
  assert.deepEqual(playerActions({ playerType: 'REGULAR', bonusAllowed: true }, { isAgent: true, canGrantSpecialBonus: true, chipsOn: true }), { adjustBalance: false, chips: false, specialBonus: false, remark: false })
  assert.equal(playerActions({ playerType: 'AGENT_CREDIT', bonusAllowed: true }, { isAgent: true, canGrantSpecialBonus: true, chipsOn: true }).chips, true)
  // Agents switched off for the whitelabel: a credit player has no chips to move (owner 2026-12-10).
  assert.equal(playerActions({ playerType: 'WHITELABEL_CREDIT', bonusAllowed: true }, { ...admin, chipsOn: false }).chips, false)
})
test('modules off (owner 2026-12-10): agent tabs, columns and row details go with their module', () => {
  assert.deepEqual(playerTabOptions(undefined, ['agents']).map((o) => o.value), ['ALL', 'DIRECT'])
  assert.equal(playerTabOptions(undefined, ['casino']).length, 5)
  assert.equal(playerParentTypeFor('SHARING', ['agents']), 'ALL')
  assert.equal(playerParentTypeFor('COMMISSION', ['agents']), 'ALL')
  assert.equal(playerParentTypeFor('DIRECT', ['agents']), 'DIRECT')
  assert.equal(playerParentTypeFor('SHARING', []), 'SHARING')
  assert.equal(shouldShowColumnForModules('Commission', ['agents']), false)
  assert.equal(shouldShowColumnForModules('Turnover', ['agents']), false)
  assert.equal(shouldShowColumnForModules('Exposure', ['sports']), true)
  assert.equal(shouldShowColumnForModules('Exposure', ['sports', 'matka']), false)
  assert.equal(shouldShowColumnForModules('Balance', ['sports', 'matka', 'agents', 'bonuses']), true)
  assert.deepEqual(playerListModuleView([]), { agentInfo: true, referredBy: true, bonus: true, exposure: true, chips: true })
  assert.deepEqual(playerListModuleView(['agents', 'referrals', 'bonuses', 'sports', 'matka']), {
    agentInfo: false, referredBy: false, bonus: false, exposure: false, chips: false,
  })
  const off = ['agents', 'bonuses', 'sports', 'matka'] as const
  assert.deepEqual(['agent', 'bonus', 'exposure', 'turnover', 'commission', 'balance'].map((key) => playerExportKeyOn(key, off)), [
    false, false, false, false, false, true,
  ])
  assert.equal(playerExportKeyOn('agent', []), true)
})
test('agents off: a credit player\'s chips and the player type go too, on the tabs that still show them', () => {
  assert.equal(playerListModuleView(['agents']).chips, false)
  assert.equal(playerListModuleView(['bonuses']).chips, true)
  for (const key of ['playerType']) {
    assert.equal(playerExportKeyOn(key, ['agents']), false, `${key} not exported with agents off`)
    assert.equal(playerExportKeyOn(key, []), true, `${key} exported with agents on`)
  }
})
