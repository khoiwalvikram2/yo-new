import assert from 'node:assert/strict'
import { afterEach, describe, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { LiveWorkspaceStats } from './LiveWorkspaceStats'

// A Stat delta reads "Up 12.5%" across the arrow's hidden direction word and the visible figure, so the
// innermost element with that whole text is the delta chip.
const deltaText = (text: string) => (_: string, element: Element | null) =>
  !!element && element.textContent === text && ![...element.children].some((child) => child.textContent === text)

const currency = vi.hoisted(() => ({
  formatAmount: vi.fn((value: number) => `INR ${value}`),
  convertFromWhitelabelCurrency: vi.fn((value: number) => value * 2),
}))
vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => currency }))

afterEach(() => { cleanup(); vi.clearAllMocks() })

const dashboard = { kpis: { wagered: 999999999, payouts: 100, activePlayers: 42, betsPerMin: 3.5 },
  breakdown: { byType: [{ bets: 17 }] } }

function Stats({ canViewFinance }: { canViewFinance: boolean }) {
  return <LiveWorkspaceStats feature="matka" dashboard={dashboard} canViewFinance={canViewFinance}
    trends={{ wageredTrend: 12.5 }} />
}

describe('live statistics access and expansion', () => {
  test('finance-restricted matka users get masked monetary values while operational counts stay visible', () => {
    render(<Stats canViewFinance={false} />)
    assert.equal(screen.getAllByText('••••').length, 3)
    assert.ok(screen.getByText('42'))
    assert.ok(screen.getByText('17'))
    assert.equal(currency.formatAmount.mock.calls.length, 0)
    assert.equal(currency.convertFromWhitelabelCurrency.mock.calls.length, 0)
  })

  test('authorized statistics convert currency; the first four figures make the strip, the rest wait in Insights', () => {
    render(<Stats canViewFinance />)
    assert.ok(screen.getByText('INR 1999999998'))
    // the trend shows on the segment itself; segments without one say what they cover
    assert.ok(screen.getByText(deltaText('Up 12.5%')))
    assert.equal(screen.getAllByText('Open bets').length, 5)
    const strip = screen.getByRole('group', { name: 'matka live figures' })
    assert.deepEqual([...strip.children].map((segment) => segment.firstElementChild?.firstElementChild?.textContent),
      ['Wagered', 'Exposure', 'Bets/min', 'Players'])
    assert.equal(strip.querySelectorAll('svg').length, 1, 'no glyphs: the one svg is the trend arrow')
    const insights = screen.getByRole('button', { name: /Insights/ })
    assert.equal(insights.getAttribute('aria-expanded'), 'false', 'closed by default')
    const more = document.getElementById(insights.getAttribute('aria-controls') ?? '') as HTMLElement
    assert.equal(more.hidden, true)
    fireEvent.click(insights)
    assert.equal(more.hidden, false)
    assert.deepEqual([...within(more).getByRole('group', { name: 'More matka live figures' }).children]
      .map((segment) => segment.firstElementChild?.firstElementChild?.textContent), ['Potential payouts', 'Total bets'])
  })

  test('the Insights button names the figures it holds', () => {
    render(<LiveWorkspaceStats feature="sports" dashboard={{ kpis: { totalStake: 5 } }} trends={null} />)
    assert.equal(screen.getByRole('group', { name: 'sports live figures' }).children.length, 4)
    assert.ok(screen.getByText(/Bets\/min · Avg odds/))
  })

  test('before the first snapshot every figure of the feature is a placeholder', () => {
    render(<LiveWorkspaceStats feature="casino" dashboard={undefined} loading trends={null} />)
    const section = screen.getByRole('region', { name: 'casino live statistics' })
    assert.equal(section.querySelectorAll('[aria-busy="true"]').length, 7)
    assert.ok(screen.getByText('Wagered'))
    assert.ok(screen.getByText('House edge'))
    // no zero figure stands in for the missing snapshot
    assert.equal(screen.queryByText('INR 0') === null, true)
  })
})
