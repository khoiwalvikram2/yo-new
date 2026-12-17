import { describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { IconPoint } from '@tabler/icons-react'
import type { ShellBadgeKey } from '../shellTypes'
import type { NavModel, NavRow } from './navModel'
import { SidebarNav } from './SidebarNav'

const counts: Partial<Record<ShellBadgeKey, number>> = { withdrawals: 12, deposits: 4, payments: 16 }
vi.mock('@/shared/services/badgeService', () => ({
  useOptionalBadgeCount: (key: ShellBadgeKey | null) => (key ? counts[key] ?? 0 : 0),
}))

const navRow = (id: string, to: string, label: string, badgeKey: ShellBadgeKey | null = null): NavRow => ({ id, to, label, icon: IconPoint, badgeKey })

const MODEL: NavModel = {
  pinned: [
    navRow('pinned|dash', '/overview', 'Dashboard'),
    navRow('pinned|wd', '/payments/withdrawal-requests', 'Withdrawals', 'withdrawals'),
  ],
  groups: [
    { key: 'trading', title: 'Gaming', icon: IconPoint, badgeKey: null, entries: [
      { kind: 'heading', id: 'trading|sports', label: 'Sports exchange' },
      { kind: 'row', row: navRow('trading|events', '/sports/events', 'Running events') },
    ] },
    { key: 'finance', title: 'Finance', icon: IconPoint, badgeKey: 'payments', entries: [
      { kind: 'row', row: navRow('finance|dep', '/payments/deposits', 'Deposit requests', 'deposits') },
      { kind: 'row', row: navRow('finance|wd', '/payments/withdrawal-requests', 'Withdrawal requests', 'withdrawals') },
    ] },
  ],
}

function renderNav(activeTo: string | null, currentGroupKey: string | null) {
  const view = render(
    <MemoryRouter>
      <SidebarNav model={MODEL} activeTo={activeTo} currentGroupKey={currentGroupKey} />
    </MemoryRouter>,
  )
  const rerender = (to: string | null, group: string | null) =>
    view.rerender(
      <MemoryRouter>
        <SidebarNav model={MODEL} activeTo={to} currentGroupKey={group} />
      </MemoryRouter>,
    )
  return { ...view, rerender }
}

const heading = (name: RegExp) => screen.getByRole('button', { name })
const expanded = (name: RegExp) => heading(name).getAttribute('aria-expanded')
const current = () => screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')

describe('SidebarNav', () => {
  test('opens only Pinned and the current page group', () => {
    renderNav('/payments/withdrawal-requests', 'finance')
    assert.equal(expanded(/^Pinned/), 'true')
    assert.equal(expanded(/^Finance/), 'true')
    assert.equal(expanded(/^Gaming/), 'false')
    assert.equal(screen.queryByRole('link', { name: /Running events/ }), null)
  })

  test('puts the current page on one row, the Pinned one first', () => {
    renderNav('/payments/withdrawal-requests', 'finance')
    const rows = current()
    assert.equal(rows.length, 1)
    assert.equal(within(rows[0]).getByText('Withdrawals').textContent, 'Withdrawals')
  })

  test('with Pinned closed, the current page is marked in its group', () => {
    renderNav('/payments/withdrawal-requests', 'finance')
    fireEvent.click(heading(/^Pinned/))
    assert.equal(current()[0].textContent?.startsWith('Withdrawal requests'), true)
  })

  test('a heading opens and closes its group; the next page reopens Pinned and its own group only', () => {
    const view = renderNav('/payments/deposits', 'finance')
    fireEvent.click(heading(/^Gaming/))
    assert.equal(expanded(/^Gaming/), 'true')
    assert.ok(screen.getByText('Sports exchange'))
    assert.ok(screen.getByRole('link', { name: /Running events/ }))

    view.rerender('/sports/events', 'trading')
    assert.equal(expanded(/^Gaming/), 'true')
    assert.equal(expanded(/^Finance/), 'false')
    assert.equal(expanded(/^Pinned/), 'true')
  })

  test('shows waiting counts on rows, and a closed group shows its total on the heading', () => {
    renderNav('/overview', null)
    assert.equal(expanded(/^Finance/), 'false')
    assert.equal(heading(/^Finance/).textContent, 'Finance16')
    const pinnedWithdrawals = screen.getByRole('link', { name: /^Withdrawals/ })
    assert.equal(pinnedWithdrawals.textContent, 'Withdrawals12')
    assert.equal(screen.getByRole('link', { name: /^Dashboard/ }).textContent, 'Dashboard')
  })

  test('a page in no group (the dashboard) opens Pinned only', () => {
    renderNav('/overview', null)
    assert.equal(expanded(/^Pinned/), 'true')
    assert.equal(expanded(/^Gaming/), 'false')
    assert.equal(expanded(/^Finance/), 'false')
    assert.equal(current()[0].textContent, 'Dashboard')
  })
})
