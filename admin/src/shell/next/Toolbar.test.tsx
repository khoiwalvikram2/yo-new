import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { ROUTES } from '@/shared/core/constants'
import { BADGE_POLL_INTERVAL_MS } from '@/shared/services/badgePollInterval'
import { useBadgeStore } from '@/shared/services/badgeService'
import { LivePill } from './LivePill'
import { pickLiveItem } from './liveItem'
import { NextShellContext } from './shellApi'
import { Toolbar } from './Toolbar'

vi.mock('./MoreMenu', () => ({
  MoreMenu: ({ extra }: { extra?: React.ReactNode }) => <><button aria-label="More actions" /><div data-testid="more-extra">{extra}</div></>,
}))

afterEach(cleanup)
beforeEach(() => {
  useBadgeStore.getState().reset()
  useAuthStore.setState({ permissions: [{ domain: 'payments.withdrawals', actions: ['view'] }] as never, agent: null, userType: 'admin', roles: ['Admin'] } as never)
  useUIStore.setState({ directorMode: 'whitelabel' })
})

function wrap(node: React.ReactNode, toggle = vi.fn(), open = true) {
  return render(
    <MemoryRouter>
      <NextShellContext.Provider value={{ sidebarOpen: open, toggleSidebar: toggle, openSearch: vi.fn() }}>{node}</NextShellContext.Provider>
    </MemoryRouter>,
  )
}

describe('Toolbar "…" menu', () => {
  test('the page\'s menu items join the shell\'s "…" menu, first', () => {
    wrap(<Toolbar page={{ title: 'Withdrawals', menu: <span>Export</span> }} />)
    assert.equal(screen.getByTestId('more-extra').textContent, 'Export')
    assert.equal(screen.getAllByRole('button', { name: 'More actions' }).length, 1)
  })

  test('a page without menu items adds nothing to it', () => {
    wrap(<Toolbar page={{ title: 'Withdrawals' }} />)
    assert.equal(screen.getByTestId('more-extra').textContent, '')
  })
})

describe('pickLiveItem', () => {
  test('withdrawals come before deposits, nothing waiting is null', () => {
    assert.equal(pickLiveItem({ withdrawals: 12, deposits: 3 })?.text, '12 withdrawals waiting')
    assert.equal(pickLiveItem({ withdrawals: 0, deposits: 1 })?.to, ROUTES.PAYMENTS_DEPOSITS)
    assert.equal(pickLiveItem({ withdrawals: 3, deposits: 1 })?.to, ROUTES.PAYMENTS_WITHDRAWALS)
    assert.equal(pickLiveItem({ withdrawals: 0, deposits: 0 }), null)
  })
})

describe('LivePill', () => {
  test('links to the waiting page, or says All clear once a poll has answered', () => {
    useBadgeStore.getState().updateAll({ withdrawals: 12 })
    wrap(<LivePill />)
    assert.equal(screen.getByRole('link', { name: /12 withdrawals waiting/ }).getAttribute('href'), ROUTES.PAYMENTS_WITHDRAWALS)
    cleanup()
    useBadgeStore.getState().reset()
    useBadgeStore.getState().updateAll({})
    wrap(<LivePill />)
    assert.ok(screen.getByText('All clear'))
  })

  test('shows nothing before the first poll has answered', () => {
    const { container } = wrap(<LivePill />)
    assert.equal(container.textContent, '')
  })

  test('holds its space, hidden from readers, while the first poll is pending', () => {
    const { container } = wrap(<LivePill />)
    const slot = container.querySelector('[data-live-pill="pending"]')
    assert.ok(slot !== null)
    assert.equal(slot?.getAttribute('aria-hidden'), 'true')
    assert.equal(container.textContent, '')
  })

  test('goes quiet when the last poll is older than two poll intervals, and returns on a fresh one', () => {
    vi.useFakeTimers()
    try {
      useBadgeStore.getState().updateAll({ withdrawals: 4 })
      const { container } = wrap(<LivePill />)
      assert.ok(container.textContent?.includes('4'))
      act(() => { vi.advanceTimersByTime(BADGE_POLL_INTERVAL_MS * 2 + BADGE_POLL_INTERVAL_MS) })
      assert.equal(container.textContent, '')
      assert.ok(container.querySelector('[data-live-pill="stale"]') !== null)
      act(() => { useBadgeStore.getState().updateAll({ withdrawals: 5 }) })
      assert.ok(container.textContent?.includes('5'))
    } finally {
      vi.useRealTimers()
    }
  })

  test('says nothing for all whitelabels at once: the pending lists answer per whitelabel only', () => {
    useAuthStore.setState({ roles: ['Super Admin'] } as never)
    useUIStore.setState({ directorMode: 'core' })
    useBadgeStore.getState().updateAll({})
    const { container } = wrap(<LivePill />)
    assert.equal(container.textContent, '')
    assert.equal(screen.queryByText('All clear') === null, true)
  })

  test("speaks for a director in core mode: the pending lists answer for the director's own whitelabel", () => {
    useAuthStore.setState({ roles: ['Director Admin'] } as never)
    useUIStore.setState({ directorMode: 'core' })
    useBadgeStore.getState().updateAll({ withdrawals: 3 })
    wrap(<LivePill />)
    assert.ok(screen.getByRole('link', { name: /^Live: 3 / }))
  })

  test('shows nothing for a user who can open neither payments page', () => {
    useAuthStore.setState({ permissions: [] } as never)
    useBadgeStore.getState().updateAll({})
    const { container } = wrap(<LivePill />)
    assert.equal(container.textContent, '')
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

  test('with no page head, the title is the current nav row\'s label, and never an empty heading', () => {
    wrap(<Toolbar page={null} fallbackTitle="Players" />)
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'Players')
    cleanup()
    wrap(<Toolbar page={null} />)
    assert.equal(screen.queryAllByRole('heading').length, 0)
  })

  test('the toggle points at the drawer it opens', () => {
    wrap(<Toolbar page={null} controls="shell-nav" />)
    assert.equal(screen.getByRole('button', { name: 'Hide sidebar' }).getAttribute('aria-controls'), 'shell-nav')
  })

  test('meta and actions both render, in one container the phone layout can move', () => {
    wrap(<Toolbar page={{ title: 'Event', meta: <span>Code 42</span>, actions: <button>Refresh</button> }} />)
    assert.ok(screen.getByText('Code 42'))
    assert.ok(screen.getByRole('button', { name: 'Refresh' }))
  })
})
