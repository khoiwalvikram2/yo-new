import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useAuthStore } from '@/shared/core/authStore'
import { FancyBookTable } from './FancyBookTable'
import styles from './MarketBook.module.css'

vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ formatAmount: (value: number) => `₹${value.toFixed(2)}`, convertFromWhitelabelCurrency: (value: number) => value * 2 }) }))
beforeEach(() => useAuthStore.setState({ agent: undefined, user: undefined, roles: [], permissions: [] }))
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const bets = [
  { id: 'a', userId: 'alice', userName: 'Alice', userFlags: { manual: ['REVIEW'], pattern: ['AUTOMATIC'] }, marketId: 'fancy-1', selectionId: 'runs', side: 'back', price: 10, oddsSize: 100, stake: 100, liability: 100, status: 'matched', agentInfo: { agentId: 'agent-1', agentName: 'Agent One', schemeType: 'SHARING', rate: 10 } },
  { id: 'b', userId: 'bob', userName: 'Bob', marketId: 'fancy-1', selectionId: 'runs', side: 'lay', price: 12, oddsSize: 100, stake: 50, liability: 50, status: 'matched' },
  { id: 'e', userId: 'eve', userName: 'Eve', marketId: 'fancy-1', selectionId: 'runs', side: 'back', price: 10, oddsSize: 100, stake: 25, liability: 25, status: 'matched', agentInfo: { agentId: 'agent-2', agentName: 'Other Agent', schemeType: 'COMMISSION', rate: 5 } },
]
function agentLogin() { useAuthStore.setState({ agent: { id: 'agent-1', tenantId: 'tenant-1', username: 'agent', phone: null, schemeType: 'SHARING', allowedDomains: ['sports'], status: 'ACTIVE', parentAgentId: null, levelIndex: 1, tallyEnabled: false, tallyDomains: [], createdAt: '2026-10-09' } }) }
const TITLE = /^Player position by final score/
function strip() { return within(screen.getByRole('list', { name: TITLE })).getAllByRole('listitem') }

describe('fancy book player table', () => {
  test('preserves summary/full range, position/name search, global totals, player indicators and market resets', () => {
    const toggle = vi.fn()
    const { rerender } = render(<FancyBookTable market={{ id: 'fancy-1' }} bets={bets} isExpanded onToggle={toggle} selectionId="runs" />)
    const table = screen.getByRole('table', { name: 'Fancy book player positions' })
    assert.equal(within(table).getAllByRole('row').length, 11)
    assert.ok(within(table).getAllByText('₹350.00').length > 0)
    assert.ok(within(table).getAllByText('AL', { exact: true }).length > 0)
    assert.ok(within(table).getAllByText('EV', { exact: true }).length > 0)
    assert.ok(within(table).getAllByLabelText('Active flags: REVIEW, AUTOMATIC').length > 0)
    fireEvent.change(screen.getByLabelText('Search position or player'), { target: { value: '10' } })
    assert.equal(within(table).getAllByRole('row').length, 2)
    fireEvent.change(screen.getByLabelText('Search position or player'), { target: { value: 'Bob' } })
    assert.equal(within(table).getAllByRole('row').length, 11)
    assert.ok(within(table).getAllByText('AL', { exact: true }).length > 0) // name search filters positions, not other players at that position
    fireEvent.click(screen.getByRole('button', { name: 'Full range' }))
    assert.equal(within(table).getAllByRole('row').length, 14)
    fireEvent.change(screen.getByLabelText('Search position or player'), { target: { value: 'missing' } })
    assert.ok(screen.getByText('No positions found'))
    fireEvent.click(screen.getByRole('button', { name: 'Collapse fancy book' }))
    assert.equal(toggle.mock.calls.length, 1)
    rerender(<FancyBookTable market={{ id: 'fancy-2' }} bets={bets.map(bet => ({ ...bet, marketId: 'fancy-2' }))} isExpanded onToggle={toggle} selectionId="runs" />)
    assert.equal((screen.getByLabelText('Search position or player') as HTMLInputElement).value, '')
    assert.equal(screen.getByRole('button', { name: 'Summary' }).getAttribute('aria-pressed'), 'true')
    assert.equal(screen.getByRole('button', { name: 'Full range' }).getAttribute('aria-pressed'), 'false')
  })
  test('retains agent-only/direct-player avatars without changing aggregate book P/L', () => {
    agentLogin()
    render(<FancyBookTable market={{ id: 'fancy-1' }} bets={bets} isExpanded onToggle={() => {}} selectionId="runs" />)
    const table = screen.getByRole('table', { name: 'Fancy book player positions' })
    assert.ok(within(table).getAllByText('AL', { exact: true }).length > 0)
    assert.ok(within(table).getAllByText('BO', { exact: true }).length > 0)
    assert.equal(Boolean(within(table).queryByText('EV', { exact: true })), false)
    assert.ok(within(table).getAllByText('₹350.00').length > 0)
  })
  test('preserves direct-child descendant scoping and explicit zero sharing metadata', () => {
    const descendants = vi.fn((id: string) => id === 'root-agent' ? ['root-agent', 'agent-1'] : [])
    const info = vi.fn((id: string) => ({ username: id === 'root-agent' ? 'Root Agent' : 'Unknown Agent', schemeType: 'SHARING', rate: 0 }))
    render(<FancyBookTable market={{ id: 'fancy-1' }} bets={bets} isExpanded onToggle={() => {}} selectionId="runs" viewContext={{ directChildAgentIds: ['root-agent'], getDescendantsOf: descendants, getAgentInfo: info }} />)
    const table = screen.getByRole('table', { name: 'Fancy book player positions' })
    assert.ok(within(table).getAllByText('AL', { exact: true }).length > 0)
    assert.ok(within(table).getAllByText('BO', { exact: true }).length > 0)
    assert.equal(Boolean(within(table).queryByText('EV', { exact: true })), false)
    assert.equal(descendants.mock.calls[0][0], 'root-agent')
    assert.equal(info.mock.calls[0][0], 'root-agent')
  })
  test('does not invent a book for empty/irrelevant bets and keeps collapsed content hidden', () => {
    const { rerender } = render(<FancyBookTable market={{ id: 'other' }} bets={bets} isExpanded onToggle={() => {}} />)
    assert.equal(Boolean(screen.queryByRole('heading', { name: TITLE })), false)
    rerender(<FancyBookTable market={{ id: 'fancy-1' }} bets={bets} isExpanded={false} onToggle={() => {}} />)
    assert.ok(screen.getByRole('button', { name: 'Expand fancy book' }))
    assert.equal(Boolean(screen.queryByRole('table')), false)
    assert.equal(Boolean(screen.queryByRole('list', { name: TITLE })), false)
    assert.equal(Boolean(screen.queryByLabelText('Search position or player')), false)
  })
})

describe('fancy position strip', () => {
  test('draws one bar per position the table shows, up for player profit and down for loss', () => {
    render(<FancyBookTable market={{ id: 'fancy-1' }} bets={bets} isExpanded onToggle={() => {}} selectionId="runs" selectionName="Runs line" />)
    assert.ok(screen.getByRole('heading', { name: 'Player position by final score · Runs line' }))
    const table = screen.getByRole('table', { name: 'Fancy book player positions' })
    const rows = within(table).getAllByRole('row').slice(1)
    const items = strip()
    assert.equal(items.length, rows.length)
    items.forEach((item, index) => {
      const position = rows[index].querySelector('td')!.textContent!.replace('Break even', '')
      const pnl = rows[index].querySelectorAll('td')[1].textContent!
      assert.equal(item.textContent!.endsWith(`At ${position}: ${pnl}`), true)
      const sign = pnl.startsWith('₹-') ? 'loss' : pnl === '₹0.00' ? 'flat' : 'profit'
      assert.equal(item.classList.contains(styles.profit), sign === 'profit')
      assert.equal(item.classList.contains(styles.loss), sign === 'loss')
      assert.equal(Boolean(item.querySelector(`.${styles.above} .${styles.fill}`)), sign === 'profit')
      assert.equal(Boolean(item.querySelector(`.${styles.below} .${styles.fill}`)), sign === 'loss')
      assert.equal(item.classList.contains(styles.breakEven), rows[index].textContent!.includes('Break even'))
    })
    fireEvent.change(screen.getByLabelText('Search position or player'), { target: { value: '10' } })
    assert.equal(strip().length, 1)
    fireEvent.change(screen.getByLabelText('Search position or player'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Full range' }))
    assert.equal(strip().length, within(table).getAllByRole('row').length - 1)
  })
  test('draws every bar on one scale from one zero line, the axis naming its top, zero and bottom (owner 2026-12-13)', () => {
    const { container } = render(<FancyBookTable market={{ id: 'fancy-1' }} bets={bets} isExpanded onToggle={() => {}} selectionId="runs" />)
    const table = screen.getByRole('table', { name: 'Fancy book player positions' })
    const values = within(table).getAllByRole('row').slice(1).map(row => Number(row.querySelectorAll('td')[1].textContent!.replace('₹', '')))
    const top = Math.max(0, ...values)
    const bottom = Math.min(0, ...values)
    const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1, signDisplay: 'exceptZero' })
    const axis = container.querySelector(`.${styles.axis}`)!
    assert.deepEqual([...axis.children].map(tick => tick.textContent), [compact.format(top), '0', compact.format(bottom)])
    const items = strip()
    const px = (element: Element | null) => Number.parseFloat((element as HTMLElement | null)?.style.height || '0')
    const up = px(items[0].querySelector(`.${styles.above}`))
    const down = px(items[0].querySelector(`.${styles.below}`))
    assert.equal(up, Math.round((up + down) * top / (top - bottom)), 'the zero line splits the plot by the top and bottom values')
    items.forEach((item, index) => {
      assert.equal(px(item.querySelector(`.${styles.above}`)), up, 'every column shares the zero line')
      const bar = px(item.querySelector(`.${styles.fill}`))
      assert.equal(bar, values[index] === 0 ? 0 : Math.max(2, Math.round(Math.abs(values[index]) / (top - bottom) * (up + down))))
      // no amount printed on every bar: a column shows only its score (and the break-even name); the axis, tooltip
      // and table carry the amounts
      const shown = [...item.children].filter(child => !child.classList.contains(styles.srOnly)).map(child => child.textContent).join('')
      const position = within(table).getAllByRole('row')[index + 1].querySelector('td')!.textContent!.replace('Break even', '')
      assert.equal(shown, `${item.classList.contains(styles.breakEven) ? 'Break-even' : ''}${position}`)
    })
  })

  test('drops an axis tick that would sit on the zero tick (a small loss under a big profit)', () => {
    const lopsided = [
      { id: 'l1', userId: 'rakesh', userName: 'rakesh', marketId: 'fancy-1', selectionId: 'runs', side: 'lay', price: 56, oddsSize: 100, stake: 1000, liability: 1000, status: 'matched' },
      { id: 'l2', userId: 'amit', userName: 'amit', marketId: 'fancy-1', selectionId: 'runs', side: 'back', price: 54, oddsSize: 100, stake: 2500, liability: 2500, status: 'matched' },
      { id: 'l3', userId: 'sunil', userName: 'sunil', marketId: 'fancy-1', selectionId: 'runs', side: 'lay', price: 58, oddsSize: 100, stake: 1500, liability: 1500, status: 'matched' },
      { id: 'l4', userId: 'vivek', userName: 'vivek', marketId: 'fancy-1', selectionId: 'runs', side: 'back', price: 57, oddsSize: 100, stake: 600, liability: 600, status: 'matched' },
    ]
    const { container } = render(<FancyBookTable market={{ id: 'fancy-1' }} bets={lopsided} isExpanded onToggle={() => {}} selectionId="runs" />)
    const ticks = [...container.querySelector(`.${styles.axis}`)!.children].map(tick => tick.textContent)
    assert.deepEqual(ticks, ['+8.8K', '0'], 'the -1.2K tick (13px under zero) is left to the Worst pill and the table')
  })

  test('each position is focusable and its tooltip leads with the P/L, then the score and players', async () => {
    render(<FancyBookTable market={{ id: 'fancy-1' }} bets={bets} isExpanded onToggle={() => {}} selectionId="runs" />)
    const table = screen.getByRole('table', { name: 'Fancy book player positions' })
    const first = within(table).getAllByRole('row')[1].querySelectorAll('td')
    const item = strip()[0]
    assert.equal(item.tabIndex, 0)
    fireEvent.focus(item)
    const tip = await screen.findByRole('tooltip')
    const players = first[2].querySelectorAll(`.${styles.player}`).length
    assert.equal(tip.querySelector('b')!.textContent, first[1].textContent)
    assert.ok(tip.textContent!.includes(`Final score ${first[0].textContent!.replace('Break even', '')} · ${players} ${players === 1 ? 'player' : 'players'}`))
  })

  test('marks the break-even with one labelled reference line, and a legend names both directions', () => {
    render(<FancyBookTable market={{ id: 'fancy-1' }} bets={bets} isExpanded onToggle={() => {}} selectionId="runs" />)
    const items = strip()
    const labelled = items.filter(item => item.textContent!.includes('Break-even'))
    assert.equal(labelled.length, 1)
    assert.ok(labelled[0].classList.contains(styles.breakEven))
    assert.ok(screen.getByText('Player wins'))
    assert.ok(screen.getByText('Player loses'))
  })

  test('keeps a long Full range strip to 25 positions around the break-even', () => {
    // positions 5..75: the players lose below 40 and win from 40 on
    const wide = [
      { id: 'w1', userId: 'alice', userName: 'Alice', marketId: 'fancy-1', selectionId: 'runs', side: 'back', price: 40, oddsSize: 100, stake: 100, liability: 100, status: 'matched' },
      { id: 'w2', userId: 'bob', userName: 'Bob', marketId: 'fancy-1', selectionId: 'runs', side: 'back', price: 10, oddsSize: 100, stake: 1, liability: 1, status: 'matched' },
      { id: 'w3', userId: 'carol', userName: 'Carol', marketId: 'fancy-1', selectionId: 'runs', side: 'lay', price: 70, oddsSize: 100, stake: 1, liability: 1, status: 'matched' },
    ]
    render(<FancyBookTable market={{ id: 'fancy-1' }} bets={wide} isExpanded onToggle={() => {}} selectionId="runs" />)
    assert.equal(strip().length, 10)
    fireEvent.click(screen.getByRole('button', { name: 'Full range' }))
    const table = screen.getByRole('table', { name: 'Fancy book player positions' })
    assert.equal(within(table).getAllByRole('row').length - 1, 71)
    const items = strip()
    assert.equal(items.length, 25)
    assert.ok(items[0].textContent!.endsWith('At 28: ₹-196.00'))
    assert.ok(items[12].textContent!.endsWith('At 40: ₹204.00'))
    assert.deepEqual(items.map(item => item.classList.contains(styles.breakEven)), items.map((_item, index) => index === 12))
    assert.ok(screen.getByText('The bars show 25 of 71 positions, around the break-even.'))
  })
})

// The position book has no player rows to open, so the agents with bets on the line are offered above the chart: an
// agent scopes the whole book (bars, pills, table) to its downline's bets, and its sub-agents go one level deeper
// (owner 2026-12-14).
describe('fancy book by agent downline', () => {
  const downlineBets = [
    { id: 'a', userId: 'alice', userName: 'Alice', marketId: 'fancy-1', selectionId: 'runs', side: 'back', price: 10, oddsSize: 100, stake: 100, liability: 100, status: 'matched', agentInfo: { agentId: 'master', agentName: 'Master', schemeType: 'SHARING', rate: 20 } },
    { id: 'd', userId: 'dave', userName: 'Dave', marketId: 'fancy-1', selectionId: 'runs', side: 'back', price: 12, oddsSize: 100, stake: 50, liability: 50, status: 'matched', agentInfo: { agentId: 'sub', agentName: 'Sub', schemeType: 'SHARING', rate: 10 } },
    { id: 'b', userId: 'bob', userName: 'Bob', marketId: 'fancy-1', selectionId: 'runs', side: 'lay', price: 12, oddsSize: 100, stake: 50, liability: 50, status: 'matched' },
  ]
  const rootView = { directChildAgentIds: ['master'], getDescendantsOf: () => ['master', 'sub'], getAgentInfo: () => ({ username: 'Master', schemeType: 'SHARING', rate: 20 }) }
  const views: Record<string, { directChildAgentIds: string[]; getDescendantsOf: (id: string) => string[]; getAgentInfo: (id: string) => { username: string; schemeType: string; rate: number } | null }> = {
    master: { directChildAgentIds: ['sub'], getDescendantsOf: () => ['sub'], getAgentInfo: () => ({ username: 'Sub', schemeType: 'SHARING', rate: 10 }) },
    sub: { directChildAgentIds: [], getDescendantsOf: id => [id], getAgentInfo: () => null },
  }
  const mountScoped = (loadDownline = vi.fn(async (agentId: string) => views[agentId])) => {
    render(<FancyBookTable market={{ id: 'fancy-1' }} bets={downlineBets} isExpanded onToggle={() => {}} selectionId="runs" viewContext={rootView} loadDownline={loadDownline} />)
    return loadDownline
  }

  test('an agent scopes the book to its downline, and its sub-agents go deeper', async () => {
    const loadDownline = mountScoped()
    assert.ok(screen.getByText('3 bets'))
    fireEvent.click(screen.getByRole('button', { name: 'Master, open downline' }))
    assert.ok(await screen.findByText('2 bets'))
    assert.deepEqual(loadDownline.mock.calls.map(call => call[0]), ['master'])
    const trail = screen.getByRole('navigation', { name: 'Book level' })
    assert.equal(within(trail).getByText('Master').getAttribute('aria-current'), 'page')
    fireEvent.click(screen.getByRole('button', { name: 'Sub, open downline' }))
    assert.ok(await screen.findByText('1 bet'))
    assert.equal(Boolean(screen.queryByRole('button', { name: /open downline/ })), false)
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Book level' })).getByRole('button', { name: 'Whole book' }))
    assert.ok(screen.getByText('3 bets'))
  })

  test('a downline that cannot load says so and can be tried again', async () => {
    let fail = true
    mountScoped(vi.fn(async (agentId: string) => { if (fail) throw new Error('Forbidden'); return views[agentId] }))
    fireEvent.click(screen.getByRole('button', { name: 'Master, open downline' }))
    assert.ok(await screen.findByText('This agent’s downline could not load.'))
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    assert.ok(await screen.findByText('2 bets'))
  })

  test('without a downline loader no agents are offered', () => {
    render(<FancyBookTable market={{ id: 'fancy-1' }} bets={downlineBets} isExpanded onToggle={() => {}} selectionId="runs" viewContext={rootView} />)
    assert.equal(Boolean(screen.queryByRole('button', { name: /open downline/ })), false)
  })
})
