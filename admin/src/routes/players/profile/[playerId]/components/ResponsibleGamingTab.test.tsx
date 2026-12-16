/**
 * Betting limits list one max bet per product. A product switched off for the whitelabel is not shown:
 * its limit line is left out instead of reading "Not set" for a product the admin cannot see.
 */
import assert from 'node:assert/strict'
import { afterEach, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import type { PlayerProfile } from '../profileModel'
import { ResponsibleGamingTab } from './ResponsibleGamingTab'

const profile = { limits: { maxBetSports: 500, maxBetCasino: 700, maxBetMatka: 900 } } as unknown as PlayerProfile

function mount() {
  render(<MemoryRouter><ResponsibleGamingTab playerId="p1" profile={profile} /></MemoryRouter>)
}

afterEach(() => {
  cleanup()
  useModuleAccessStore.getState().setModulesOff([])
})

test('every product on lists a max bet for sports, casino and matka', () => {
  mount()
  assert.ok(screen.queryByText('Max bet - sports') !== null, 'sports max bet shown')
  assert.ok(screen.queryByText('Max bet - casino') !== null, 'casino max bet shown')
  assert.ok(screen.queryByText('Max bet - Matka') !== null, 'matka max bet shown')
})

test('with casino and matka off only the sports max bet is listed', () => {
  useModuleAccessStore.getState().setModulesOff(['casino', 'matka'])
  mount()
  assert.ok(screen.queryByText('Max bet - sports') !== null, 'sports max bet shown')
  assert.ok(screen.queryByText('Max bet - casino') === null, 'no casino max bet')
  assert.ok(screen.queryByText('Max bet - Matka') === null, 'no matka max bet')
  assert.ok(screen.queryByText('Daily stake limit') !== null, 'overall limits stay')
})
