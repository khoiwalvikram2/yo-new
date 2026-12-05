import assert from 'node:assert/strict'
import { test } from 'vitest'
import { playerQueryScope, playerTabOptions, listColumns, isCreditView, cellApplies, playerActions } from './playersSearchModel'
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
test('a list holds at most seven columns: cash views show deposits and withdrawals, credit views the chips reference', () => {
  const cash = ['Player', 'Status', 'Balance', 'Deposits', 'Withdrawals', 'P/L']
  const credit = ['Player', 'Status', 'Balance', 'Credit ref', 'Ref P/L', 'P/L']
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
  assert.equal(cellApplies('Credit ref', 'REGULAR'), false)
  assert.equal(cellApplies('Ref P/L', 'AGENT_CREDIT'), true)
  assert.equal(cellApplies('Balance', 'WHITELABEL_CREDIT'), true)
  assert.equal(cellApplies('P/L', 'SHARING_AGENT_PLAYER'), true)
  assert.equal(cellApplies('Deposits', undefined), true)
})
test('row actions keep today\'s rules: wallet or chips, bonus and remark for admins only', () => {
  const admin = { isAgent: false, canGrantSpecialBonus: true }
  assert.deepEqual(playerActions({ playerType: 'REGULAR', bonusAllowed: true }, admin), { adjustBalance: true, chips: false, specialBonus: true, remark: true })
  // A credit player moves chips, never a cash adjustment or a bonus (the server refuses both).
  assert.deepEqual(playerActions({ playerType: 'WHITELABEL_CREDIT', bonusAllowed: true }, admin), { adjustBalance: false, chips: true, specialBonus: false, remark: true })
  assert.equal(playerActions({ playerType: 'REGULAR', bonusAllowed: false }, admin).specialBonus, false)
  assert.equal(playerActions({ playerType: 'REGULAR', bonusAllowed: true }, { ...admin, canGrantSpecialBonus: false }).specialBonus, false)
  assert.deepEqual(playerActions({ playerType: 'REGULAR', bonusAllowed: true }, { isAgent: true, canGrantSpecialBonus: true }), { adjustBalance: false, chips: false, specialBonus: false, remark: false })
  assert.equal(playerActions({ playerType: 'AGENT_CREDIT', bonusAllowed: true }, { isAgent: true, canGrantSpecialBonus: true }).chips, true)
})
