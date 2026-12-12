import assert from 'node:assert/strict'
import { test } from 'vitest'
import { playerQueryScope, playerTabOptions, getAllHeaders, shouldShowColumnForParentType, shouldShowColumnForPlayer, playerParentTypeFor, shouldShowColumnForModules, playerListModuleView, playerExportKeyOn } from './playersSearchModel'
test('agent/admin query ownership and tabs retain the original scope contract', () => {
  assert.deepEqual(playerQueryScope('ALL', false), { parentType: undefined, onlyDirect: undefined })
  assert.deepEqual(playerQueryScope('CREDIT', false), { parentType: 'CREDIT', onlyDirect: undefined })
  assert.deepEqual(playerQueryScope('DIRECT', true), { parentType: undefined, onlyDirect: true })
  assert.deepEqual(playerQueryScope('SUB_AGENTS', true), { parentType: undefined, onlyDirect: false })
  assert.equal(playerTabOptions('COMMISSION').length, 0); assert.equal(playerTabOptions('SHARING').length, 3); assert.equal(playerTabOptions().length, 5)
})
test('scheme column priority, mixed admin rows and per-player cells preserve every type', () => {
  assert.equal(getAllHeaders().length, 12)
  // Credit players are on chips: Credit Ref and Ref P/L replace the old Credit and Settlement columns.
  assert.equal(getAllHeaders().includes('Credit'), false); assert.equal(getAllHeaders().includes('Settlement'), false)
  assert.equal(shouldShowColumnForParentType('Deposits/Withdrawals', 'ALL', 'CREDIT'), false)
  for (const column of ['Balance', 'Credit Ref', 'Ref P/L', 'Exposure']) assert.equal(shouldShowColumnForParentType(column, 'ALL', 'CREDIT'), true, column)
  assert.equal(shouldShowColumnForParentType('Credit Ref', 'ALL', 'SHARING'), false)
  assert.equal(shouldShowColumnForParentType('Commission', 'DIRECT', 'COMMISSION'), true)
  assert.equal(shouldShowColumnForParentType('Credit Ref', 'DIRECT'), true)
  assert.equal(shouldShowColumnForParentType('Ref P/L', 'CREDIT'), true)
  assert.equal(shouldShowColumnForPlayer('Balance', 'WHITELABEL_CREDIT'), true)
  assert.equal(shouldShowColumnForPlayer('Credit Ref', 'REGULAR'), false)
  assert.equal(shouldShowColumnForPlayer('Ref P/L', 'AGENT_CREDIT'), true)
  assert.equal(shouldShowColumnForPlayer('Performance', 'COMMISSION_AGENT_PLAYER'), true)
  assert.equal(shouldShowColumnForPlayer('Commission', 'SHARING_AGENT_PLAYER'), false)
  assert.equal(shouldShowColumnForPlayer('Turnover', 'COMMISSION_AGENT_PLAYER'), true)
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
test('agents off: a credit player\'s chips columns and the player type go too, on the tabs that still show them', () => {
  // All Players and Direct Players (the two tabs left with agents off) list Credit Ref and Ref P/L by parent type.
  for (const tab of ['ALL', 'DIRECT']) for (const column of ['Credit Ref', 'Ref P/L']) {
    assert.equal(shouldShowColumnForParentType(column, tab), true, `${tab} ${column} by parent type`)
    assert.equal(shouldShowColumnForModules(column, ['agents']), false, `${column} hidden with agents off`)
    assert.equal(shouldShowColumnForModules(column, ['bonuses', 'referrals', 'sports', 'casino', 'matka']), true, `${column} kept with agents on`)
  }
  assert.equal(playerListModuleView(['agents']).chips, false)
  assert.equal(playerListModuleView(['bonuses']).chips, true)
  for (const key of ['creditReference', 'refPnl', 'playerType']) {
    assert.equal(playerExportKeyOn(key, ['agents']), false, `${key} not exported with agents off`)
    assert.equal(playerExportKeyOn(key, []), true, `${key} exported with agents on`)
  }
})
