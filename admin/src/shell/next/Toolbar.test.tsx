import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useBadgeStore } from '@/shared/services/badgeService'
import { LivePill } from './LivePill'
import { pickLiveItem } from './liveItem'
import { NextShellContext } from './shellApi'
import { Toolbar } from './Toolbar'

vi.mock('./MoreMenu', () => ({ MoreMenu: () => <button aria-label="More actions" /> }))

afterEach(cleanup)
beforeEach(() => useBadgeStore.getState().reset())

function wrap(node: React.ReactNode, toggle = vi.fn(), open = true) {
  return render(
    <MemoryRouter>
      <NextShellContext.Provider value={{ sidebarOpen: open, toggleSidebar: toggle, openSearch: vi.fn() }}>{node}</NextShellContext.Provider>
    </MemoryRouter>,
  )
}

describe('pickLiveItem', () => {
  test('withdrawals come before deposits, nothing waiting is null', () => {
    assert.equal(pickLiveItem({ withdrawals: 12, deposits: 3 })?.text, '12 withdrawals waiting')
    assert.equal(pickLiveItem({ withdrawals: 0, deposits: 1 })?.to, '/payments/deposits')
    assert.equal(pickLiveItem({ withdrawals: 0, deposits: 0 }), null)
  })
})

describe('LivePill', () => {
  test('links to the waiting page, or says All clear', () => {
    useBadgeStore.getState().updateAll({ withdrawals: 12 })
    wrap(<LivePill />)
    assert.equal(screen.getByRole('link', { name: /12 withdrawals waiting/ }).getAttribute('href'), '/payments/withdrawals')
    cleanup()
    useBadgeStore.getState().reset()
    wrap(<LivePill />)
    assert.ok(screen.getByText('All clear'))
  })
})

describe('Toolbar', () => {
  test('shows the page title, second line, actions and the sidebar toggle', () => {
    const toggle = vi.fn()
    wrap(<Toolbar page={{ title: 'Dashboard', sub: 'Overview · rosebet.club', actions: <button>Export</button> }} />, toggle)
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'Dashboard')
    assert.ok(screen.getByText('Overview · rosebet.club'))
    assert.ok(screen.getByRole('button', { name: 'Export' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hide sidebar' }))
    assert.equal(toggle.mock.calls.length, 1)
  })

  test('labels the toggle Show sidebar while closed', () => {
    wrap(<Toolbar page={null} />, vi.fn(), false)
    assert.ok(screen.getByRole('button', { name: 'Show sidebar' }))
  })
})
