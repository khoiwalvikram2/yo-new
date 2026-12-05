import { describe, test, vi, beforeEach } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { deriveTopbarRoles, type TopbarRoles } from '../topbar/topbarRoles'
import type { NavDrawerApi } from '../useNavDrawer'
import { Sidebar } from './Sidebar'

const state = vi.hoisted(() => ({
  roles: null as TopbarRoles | null,
  whitelabel: null as { id: string; name: string; logoUrl?: string } | null,
}))

vi.mock('../topbar/useTopbarRoles', () => ({ useTopbarRoles: () => state.roles }))
vi.mock('@/shared/core/useWhitelabels', () => ({ useCurrentWhitelabel: () => ({ whitelabel: state.whitelabel, loading: false }) }))
vi.mock('@/shared/services/badgeService', () => ({ useOptionalBadgeCount: () => 0 }))
vi.mock('../topbar/NotificationBell', () => ({ NotificationBell: ({ category }: { category: string }) => <button type="button">{`bell ${category}`}</button> }))
vi.mock('../topbar/SuperAdminSwitcher', () => ({ SuperAdminSwitcher: () => <p>super admin switcher</p> }))
vi.mock('../topbar/TenantCurrencyControls', () => ({ TenantCurrencyControls: () => <p>tenant and currency</p> }))
vi.mock('../topbar/WhitelabelWallet', () => ({ WhitelabelWallet: () => <p>whitelabel wallet</p> }))
vi.mock('../topbar/AgentCreditWallet', () => ({ AgentCreditWallet: () => <p>credit wallet</p> }))
vi.mock('../topbar/AgentSharingWallet', () => ({ AgentSharingWallet: () => <p>sharing wallet</p> }))
vi.mock('../topbar/AgentCommissionWallet', () => ({ AgentCommissionWallet: () => <p>commission wallet</p> }))
vi.mock('../topbar/ThemeToggle', () => ({ ThemeToggle: () => <button type="button">theme</button> }))
vi.mock('../topbar/useIstClock', () => ({ useIstClock: () => ({ date: 'Thu, 03 Dec 2026', time: '21:52 IST' }) }))
vi.mock('../topbar/useLogout', () => ({ useLogout: () => async () => {} }))
vi.mock('@/shared/ui/ChangePasswordModal', () => ({ ChangePasswordModal: () => null }))

function roles(list: string[], extra: { isAgent?: boolean; agentSchemeType?: string } = {}): TopbarRoles {
  return deriveTopbarRoles({ roles: list, isAgent: extra.isAgent ?? false, agentSchemeType: extra.agentSchemeType, userName: 'Aarav Mehta', agentUsername: null })
}

const wideDrawer = { isDrawer: false, open: false, setOpen: () => {} } as unknown as NavDrawerApi

function renderSidebar(onSearch = () => {}) {
  return render(
    <MemoryRouter>
      <Sidebar model={{ pinned: [], groups: [] }} activeTo={null} currentGroupKey={null} drawer={wideDrawer} hidden={false} onSearch={onSearch} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  state.roles = roles(['Super Admin'])
  state.whitelabel = { id: 'wl-1', name: 'rosebet.club' }
})

describe('Sidebar whitelabel row', () => {
  test("shows the whitelabel's name as its wordmark and its initials when it has no logo", () => {
    renderSidebar()
    const row = screen.getByRole('button', { name: 'Whitelabel rosebet.club. Switch whitelabel' })
    assert.equal(row.textContent, 'ROrosebet.club')
  })

  test('for all whitelabels at once it shows the platform, not the last whitelabel picked', () => {
    useAuthStore.setState({ roles: ['Super Admin'] } as never)
    useUIStore.setState({ directorMode: 'core' })
    try {
      state.whitelabel = { id: 'demo-club', name: 'Demo Club', logoUrl: 'https://cdn.example/demo.png' }
      const { container } = renderSidebar()
      assert.ok(screen.getByRole('button', { name: 'Whitelabel GameDash. Switch whitelabel' }))
      assert.equal(container.querySelector('img') === null, true)
    } finally {
      useAuthStore.setState({ roles: [] } as never)
      useUIStore.setState({ directorMode: 'whitelabel' })
    }
  })

  test("for a director in core mode it shows the director's own whitelabel, whose figures the pages get", () => {
    state.roles = roles(['Director Admin'])
    useAuthStore.setState({ roles: ['Director Admin'] } as never)
    useUIStore.setState({ directorMode: 'core' })
    try {
      state.whitelabel = { id: 'demo-club', name: 'Demo Club', logoUrl: 'https://cdn.example/demo.png' }
      const { container } = renderSidebar()
      assert.ok(screen.getByRole('button', { name: 'Demo Club. Wallet and settings' }))
      assert.equal(container.querySelector('img')?.getAttribute('src'), 'https://cdn.example/demo.png')
    } finally {
      useAuthStore.setState({ roles: [] } as never)
      useUIStore.setState({ directorMode: 'whitelabel' })
    }
  })

  test("shows the whitelabel's own logo when it has one", () => {
    state.whitelabel = { id: 'wl-1', name: 'rosebet.club', logoUrl: 'https://cdn.example/logo.png' }
    const { container } = renderSidebar()
    assert.equal(container.querySelector('img')?.getAttribute('src'), 'https://cdn.example/logo.png')
  })

  test("is the super admin's whitelabel switcher, and super admins get no bells", async () => {
    renderSidebar()
    assert.equal(screen.queryByRole('button', { name: /^bell/ }), null)
    fireEvent.click(screen.getByRole('button', { name: /Switch whitelabel/ }))
    await waitFor(() => assert.ok(screen.getByText('super admin switcher')))
  })

  test("opens a whitelabel admin's wallet, with the Alerts and Tasks bells beside it", async () => {
    state.roles = roles(['Whitelabel Admin'])
    renderSidebar()
    assert.ok(screen.getByRole('button', { name: 'bell general' }))
    assert.ok(screen.getByRole('button', { name: 'bell task' }))
    fireEvent.click(screen.getByRole('button', { name: 'rosebet.club. Wallet and settings' }))
    await waitFor(() => assert.ok(screen.getByText('whitelabel wallet')))
  })

  test('is a plain row for someone with nothing to switch', () => {
    state.roles = roles([], { isAgent: true, agentSchemeType: 'NONE' })
    state.whitelabel = null
    renderSidebar()
    assert.equal(screen.queryByRole('button', { name: /Switch whitelabel|Wallet and settings/ }), null)
    assert.ok(screen.getByText('GameDash'))
  })

  test('the wordmark lightens a domain ending only', () => {
    const { container, unmount } = renderSidebar()
    assert.equal(container.querySelector('[class*="wordmark"] span')?.textContent, '.club')
    unmount()
    state.whitelabel = { id: 'wl-1', name: 'Royal Exchange' }
    const second = renderSidebar()
    assert.equal(second.container.querySelector('[class*="wordmark"]')?.textContent, 'Royal Exchange')
    assert.equal(second.container.querySelector('[class*="wordmark"] span'), null)
  })
})

describe('Sidebar search and account rows', () => {
  test('the Search row opens the ⌘K search', () => {
    let opened = 0
    renderSidebar(() => { opened += 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Search, Command K' }))
    assert.equal(opened, 1)
  })

  test('the account row names the user, shows the IST time and opens the profile menu', async () => {
    renderSidebar()
    const who = screen.getByRole('button', { name: 'Aarav Mehta, Administrator. Account menu.' })
    assert.match(who.textContent ?? '', /^AMAarav Mehta21:52 IST · /)
    assert.ok(screen.getByRole('button', { name: 'theme' }))
    fireEvent.click(who)
    await waitFor(() => assert.ok(screen.getByRole('menuitem', { name: /Sign out/ })))
    assert.ok(screen.getByRole('menuitem', { name: /Change Password/ }))
  })
})
