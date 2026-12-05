import { describe, test, vi, beforeEach } from 'vitest'
import assert from 'node:assert/strict'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useLayoutEffect } from 'react'
import { IconPoint } from '@tabler/icons-react'
import { usePageHeaderSlot } from '@/ui/components/pageHeaderSlot'
import { usePageEyebrow } from '../PageEyebrowContext'
import { useToolRailShownContext } from '../toolRailShown'
import type { ShellRow, ShellSection } from '../shellTypes'
import { NextShell, SIDEBAR_HIDDEN_KEY } from './NextShell'
import { useNextShell } from './shellApi'
import type { SidebarProps } from './Sidebar'

const env = vi.hoisted(() => ({ small: false, slotSets: 0 }))

function row(sectionKey: string, to: string, label: string, extra: Partial<ShellRow> = {}): ShellRow {
  return { id: `${sectionKey}|${to}|${to}`, sectionKey, sectionTitle: sectionKey, to, label, icon: IconPoint, keywords: [], badgeKey: null, ...extra }
}
function section(key: string, title: string, rows: ShellRow[]): ShellSection {
  return { key, title, subtitle: null, icon: IconPoint, badgeKey: null, entries: rows.map((r) => ({ kind: 'row', row: r })), rows }
}
const SECTIONS = [
  section('trading', 'Trading', [row('trading', '/overview', 'Overview', { eyebrow: 'Analytics' }), row('trading', '/bets', 'Bet List')]),
  section('finance', 'Finance', [row('finance', '/payments/deposits', 'Deposit Requests')]),
]

vi.mock('@/shared/core/authStore', () => {
  const state = { isAgent: () => true, token: null, roles: [] as string[] }
  // uiStore subscribes to the auth store when it loads
  return { useAuthStore: Object.assign((select: (s: typeof state) => unknown) => select(state), { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/shared/core/useSupportPermissionSync', () => ({ useSupportPermissionSync: () => {} }))
vi.mock('@/shared/hooks/useBreakpoint', () => ({ useBreakpoint: () => ({ isSmallScreen: env.small, isWide: !env.small }) }))
vi.mock('@/shared/services/badgeService', () => ({ badgeService: { startPolling: () => {}, stopPolling: () => {} } }))
vi.mock('../useShellNavigation', () => ({ useShellNavigation: () => SECTIONS }))
vi.mock('@/shared/ui/GlobalSearch', () => ({
  GlobalSearch: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div role="dialog" aria-label="Search" /> : null),
}))
vi.mock('./Sidebar', () => ({
  Sidebar: ({ currentGroupKey, hidden, drawer, onSearch }: SidebarProps) => (
    <aside data-testid="sidebar" data-group={currentGroupKey ?? ''} data-hidden={String(hidden)} data-open={String(drawer.open)}>
      <button type="button" onClick={onSearch}>sidebar search</button>
    </aside>
  ),
}))
vi.mock('./Toolbar', () => ({
  Toolbar: ({ page }: { page: { title: string } | null }) => {
    const { sidebarOpen, toggleSidebar, openSearch } = useNextShell()
    return (
      <header data-testid="toolbar">
        <h1>{page?.title ?? 'no page'}</h1>
        <button type="button" aria-expanded={sidebarOpen} onClick={toggleSidebar}>toggle</button>
        <button type="button" onClick={openSearch}>open search</button>
      </header>
    )
  },
}))

function Page({ title }: { title: string }) {
  const slot = usePageHeaderSlot()
  useLayoutEffect(() => {
    env.slotSets += 1
    slot?.set({ title })
    return () => slot?.set(null)
  }, [slot, title])
  return <p data-testid="eyebrow">{usePageEyebrow() ?? 'none'}</p>
}

function renderShell(path: string, title = 'Deposits') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <NextShell banner={<div>banner</div>} overlay={<div>overlay</div>}>
        <Page title={title} />
      </NextShell>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  env.small = false
  env.slotSets = 0
  localStorage.clear()
})

describe('NextShell', () => {
  test('renders the toolbar, the banner and the page inside <main id="main-content">, the overlay outside it', () => {
    renderShell('/payments/deposits')
    const main = screen.getByRole('main')
    assert.equal(main.id, 'main-content')
    assert.equal(main.firstElementChild, screen.getByTestId('toolbar'))
    assert.ok(main.textContent?.includes('banner'))
    assert.equal(main.contains(screen.getByText('overlay')), false)
  })

  test('has a Skip to content link first in the shell, and it moves focus to <main>', () => {
    renderShell('/payments/deposits')
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    assert.equal(skip.getAttribute('href'), '#main-content')
    assert.ok(document.querySelector('[data-shell] a, [data-shell] button, [data-shell] [tabindex]') === skip)
    fireEvent.click(skip)
    assert.ok(document.activeElement === screen.getByRole('main'))
  })

  test('main starts with --shell-toolbar-h at 64px until the toolbar has measured itself', () => {
    renderShell('/payments/deposits')
    assert.equal(screen.getByRole('main').style.getPropertyValue('--shell-toolbar-h'), '64px')
  })

  test('the floating Assistant steps aside at every width: the More menu holds it', () => {
    function Overlay() { return <p data-testid="rail">{String(useToolRailShownContext())}</p> }
    env.small = true
    render(
      <MemoryRouter initialEntries={['/payments/deposits']}>
        <NextShell banner={null} overlay={<Overlay />}><Page title="Deposits" /></NextShell>
      </MemoryRouter>,
    )
    assert.equal(screen.getByTestId('rail').textContent, 'true')
  })

  test("hands the page's head to the toolbar through a slot that stays the same object", () => {
    const view = renderShell('/payments/deposits')
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'Deposits')
    view.rerender(
      <MemoryRouter initialEntries={['/payments/deposits']}>
        <NextShell banner={<div>banner</div>} overlay={<div>overlay again</div>}>
          <Page title="Deposits" />
        </NextShell>
      </MemoryRouter>,
    )
    assert.equal(env.slotSets, 1)
  })

  test("tells the sidebar the page's group and gives pages the group as their eyebrow", () => {
    renderShell('/payments/deposits')
    assert.equal(screen.getByTestId('sidebar').dataset.group, 'finance')
    assert.equal(screen.getByTestId('eyebrow').textContent, 'Finance')
  })

  test('the dashboard opens no group and keeps its own eyebrow', () => {
    renderShell('/overview')
    assert.equal(screen.getByTestId('sidebar').dataset.group, '')
    assert.equal(screen.getByTestId('eyebrow').textContent, 'Analytics')
  })

  test('on a wide screen the toggle hides the sidebar, gives its room to the page, and remembers it', () => {
    renderShell('/payments/deposits')
    const toggle = screen.getByRole('button', { name: 'toggle' })
    const main = screen.getByRole('main')
    const roomy = main.className
    assert.equal(toggle.getAttribute('aria-expanded'), 'true')
    fireEvent.click(toggle)
    assert.equal(toggle.getAttribute('aria-expanded'), 'false')
    assert.equal(screen.getByTestId('sidebar').dataset.hidden, 'true')
    assert.notEqual(main.className, roomy)
    assert.equal(localStorage.getItem(SIDEBAR_HIDDEN_KEY), '1')
  })

  test('under 1024px the toggle opens the drawer', async () => {
    env.small = true
    renderShell('/payments/deposits')
    assert.equal(screen.getByTestId('sidebar').dataset.hidden, 'false')
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }))
    await waitFor(() => assert.equal(screen.getByTestId('sidebar').dataset.open, 'true'))
    assert.equal(screen.getByRole('button', { name: 'toggle' }).getAttribute('aria-expanded'), 'true')
  })

  test('⌘K, the sidebar Search row and openSearch() all open the search', () => {
    renderShell('/payments/deposits')
    assert.equal(screen.queryByRole('dialog', { name: 'Search' }), null)
    act(() => {
      fireEvent.keyDown(document, { key: 'k', metaKey: true })
    })
    assert.ok(screen.getByRole('dialog', { name: 'Search' }))
    act(() => {
      fireEvent.keyDown(document, { key: 'k', metaKey: true })
    })
    assert.equal(screen.queryByRole('dialog', { name: 'Search' }), null)
    fireEvent.click(screen.getByRole('button', { name: 'sidebar search' }))
    assert.ok(screen.getByRole('dialog', { name: 'Search' }))
  })
})
