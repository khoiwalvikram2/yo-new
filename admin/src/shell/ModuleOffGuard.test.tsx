/**
 * Owner 2026-12-10: a typed or bookmarked address of a module the whitelabel switched off shows that the module is
 * off, inside the shell, with a way to the dashboard; the page itself never mounts (so its queries never run). A
 * Super Admin's store is always empty, so the guard never shows for one.
 */
import assert from 'node:assert/strict'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, test } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/shared/core/authStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { ModuleOffGuard } from './ModuleOffGuard'

function show(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ModuleOffGuard>
        <p>The page itself</p>
      </ModuleOffGuard>
    </MemoryRouter>,
  )
}

const pageShown = () => screen.queryByText('The page itself') !== null

beforeEach(() => {
  useAuthStore.setState({ token: 'session-token', agent: undefined, user: { id: '1', name: 'Admin' } as never, roles: ['Whitelabel Admin'], permissions: [] })
})
afterEach(() => {
  cleanup()
  useModuleAccessStore.getState().setModulesOff([])
})

describe('a page of a switched-off module', () => {
  test('shows that the module is off, not the page, with a way to the dashboard', () => {
    useModuleAccessStore.getState().setModulesOff(['casino'])
    show('/casino/management')
    assert.equal(pageShown(), false, 'the page mounted')
    assert.ok(screen.getByText('Casino is switched off for this site'))
    assert.equal(screen.getByRole('link', { name: 'Go to dashboard' }).getAttribute('href'), '/overview')
  })

  test('a page below a module prefix is covered too, and plural modules read naturally', () => {
    useModuleAccessStore.getState().setModulesOff(['agents'])
    show('/reporting/agents/performance')
    assert.equal(pageShown(), false)
    assert.ok(screen.getByText('Agents are switched off for this site'))
  })

  test('the admin is sent to a home page its permissions open, never to an off module', () => {
    useAuthStore.setState({ permissions: [{ domain: 'payments.withdrawals', actions: ['view'] }] })
    useModuleAccessStore.getState().setModulesOff(['bonuses'])
    show('/bonuses')
    assert.equal(screen.getByRole('link', { name: 'Go to dashboard' }).getAttribute('href'), '/payments/withdrawal-requests')
  })

  test('an agent is sent to its own dashboard', () => {
    useAuthStore.setState({ user: undefined, roles: [], agent: { id: 'a1', status: 'ACTIVE', allowedDomains: ['casino'] } as never })
    useModuleAccessStore.getState().setModulesOff(['casino'])
    show('/casino/live')
    assert.equal(screen.getByRole('link', { name: 'Go to dashboard' }).getAttribute('href'), '/agent')
  })

  test('the page comes back when the module is switched on again, without a reload', () => {
    useModuleAccessStore.getState().setModulesOff(['matka'])
    show('/matka/results')
    assert.equal(pageShown(), false)
    act(() => useModuleAccessStore.getState().setModulesOff([]))
    assert.equal(pageShown(), true)
  })
})

describe('every other page', () => {
  test.each(['/players/search', '/bets', '/overview', '/reporting/pnl', '/casino/live'])('%s opens with the other modules off', (path) => {
    useModuleAccessStore.getState().setModulesOff(path === '/casino/live' ? ['sports', 'matka'] : ['casino', 'agents', 'bonuses'])
    show(path)
    assert.equal(pageShown(), true)
  })

  test('nothing is off (a Super Admin): every module page opens', () => {
    show('/agents')
    assert.equal(pageShown(), true)
  })
})
