/**
 * A whitelabel's switched-off modules on the dashboard's Players and Agents tabs (owner 2026-12-10): with agents off
 * the Players tab has no mix by how players joined and names no agent; an off product leaves no part in the Agents
 * tab's commission line.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, screen, within } from '@testing-library/react'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import type { AdminModule } from '@/shared/core/adminModules'
import { PlayersBento } from './bento/PlayersBento'
import { AgentsBento } from './bento/AgentsBento'
import { mount } from './bentoFixtures'

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount,
    formatAmount: (amount: number) => `INR ${amount}`,
  }),
}))

afterEach(() => {
  cleanup()
  useModuleAccessStore.getState().setModulesOff([])
})

const off = (...modules: AdminModule[]) => useModuleAccessStore.getState().setModulesOff(modules)

describe('Dashboard tabs with modules switched off', () => {
  test('Players: no mix by how players joined and no agent names with agents off', async () => {
    off('agents')
    mount(<PlayersBento />)
    const mix = await screen.findByRole('region', { name: 'Player mix' })
    assert.ok(within(mix).getByText('By status'))
    assert.equal(within(mix).queryByText('How they joined'), null)
    assert.equal(screen.queryByText('Commission agent players'), null)
    assert.equal(screen.queryByText(/neha/), null)
  })

  test('Agents: commission by domain leaves out the off products; the total stays the server\'s', async () => {
    off('casino')
    mount(<AgentsBento />)
    const commission = await screen.findByRole('region', { name: 'Commission' })
    assert.ok(within(commission).getByText('Sports 33%'))
    assert.ok(within(commission).getByText('INR 4500'))
  })
})
