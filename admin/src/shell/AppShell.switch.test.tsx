import { beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AppShell } from './AppShell'
import { SHELL_CHOICE_KEY } from './next/shellChoice'

vi.mock('./next/NextShell', () => ({ NextShell: ({ children }: { children: ReactNode }) => <div data-testid="next-shell">{children}</div> }))

// the classic shell's parts, stubbed as in AppShell.pageEyebrow.test.tsx
// api.ts subscribes to the store at load (it empties the Apollo cache on sign-out).
vi.mock('@/shared/core/authStore', () => ({ useAuthStore: Object.assign((select: (s: { isAgent: () => boolean }) => unknown) => select({ isAgent: () => true }), { subscribe: () => () => {} }) }))
vi.mock('@/shared/core/useSupportPermissionSync', () => ({ useSupportPermissionSync: () => {} }))
vi.mock('@/shared/core/uiStore', () => ({ useUIStore: (select: (s: object) => unknown) => select({ panelCollapsed: false, setPanelCollapsed: () => {} }) }))
vi.mock('@/shared/core/useWhitelabels', () => ({ useCurrentWhitelabel: () => ({ whitelabel: null }) }))
vi.mock('@/shared/hooks/useBreakpoint', () => ({ useBreakpoint: () => ({ isWide: true, isSmallScreen: false }) }))
vi.mock('./useShellNavigation', () => ({ useShellNavigation: () => [] }))
vi.mock('./usePanelLayout', () => ({ usePanelLayout: () => ({ showPanelToggle: false, panelExpanded: true, togglePanel: () => {}, revealPanel: () => {} }) }))
vi.mock('./useNavDrawer', () => ({ useNavDrawer: () => ({ isDrawer: false, setOpen: () => {}, burgerRef: () => {}, getBurgerProps: () => ({}) }) }))
vi.mock('./NavDrawer', () => ({ NavDrawer: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('./Rail', () => ({ Rail: () => <nav aria-label="Section rail" /> }))
vi.mock('./ContextPanel', () => ({ ContextPanel: () => null }))
vi.mock('./Topbar', () => ({ Topbar: () => <header data-testid="classic-topbar" /> }))
vi.mock('./ToolRail', () => ({ ToolRail: () => null }))

function GoTo({ to }: { to: string }) {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(to)}>{`go ${to}`}</button>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell>
        <GoTo to="/players" />
        <GoTo to="/players?shell=next" />
      </AppShell>
    </MemoryRouter>,
  )
}

const isClassic = () => screen.queryByTestId('classic-topbar') !== null
const isNext = () => screen.queryByTestId('next-shell') !== null

beforeEach(() => localStorage.clear())

describe('AppShell switch', () => {
  test('draws the new shell by default', () => {
    renderAt('/overview')
    assert.equal(isNext(), true)
    assert.equal(isClassic(), false)
  })

  test('?shell=classic draws the classic shell, and it stays after the query is gone', () => {
    renderAt('/overview?shell=classic')
    assert.equal(isClassic(), true)
    fireEvent.click(screen.getByRole('button', { name: 'go /players' }))
    assert.equal(isClassic(), true)
    assert.equal(localStorage.getItem(SHELL_CHOICE_KEY), 'classic')
  })

  test('?shell=next returns to the new shell', () => {
    localStorage.setItem(SHELL_CHOICE_KEY, 'classic')
    renderAt('/overview')
    assert.equal(isClassic(), true)
    fireEvent.click(screen.getByRole('button', { name: 'go /players?shell=next' }))
    assert.equal(isNext(), true)
  })
})
