/**
 * The Financial tab's Net Position card (owner 2026-12-18): every line all time, in the order the owner's sheet
 * lists them, Net as the server adds it, chips and bonus shown but not counted, agent lines with their
 * not-settled part and their agents. Design: docs/superpowers/specs/2026-12-18-dashboard-net-position-design.md.
 */
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { DASHBOARD_NET_POSITION_QUERY } from '../graphql'
import { NetPositionCard } from './NetPositionCard'

const mocks = vi.hoisted(() => ({ useQuery: vi.fn() }))

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  return { ...actual, useQuery: mocks.useQuery }
})

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount,
    formatAmount: (amount: number) => `INR ${amount}`,
  }),
}))

const agent = (agentId: string, username: string, total: number, pending: number) =>
  ({ __typename: 'DashboardNetPositionAgent', agentId, username, total, pending })

const NP = {
  __typename: 'DashboardNetPosition',
  deposits: 25000000, withdrawals: 10000000, withdrawalsInProgress: 50000, cashBalance: 300000, referralBalance: 5000,
  creditChips: 70000, bonusReleased: 500000, bonusCash: 300000, bonusOtp: 150000, bonusRollOver: 50000, bonusOther: 0,
  agentCommission: 800000, agentCommissionPending: 200000,
  sharingPL: -600000, sharingPending: -100000, creditPL: 40000, creditPending: 0, directCreditPL: 10000,
  // 25,000,000 − 10,000,000 − 50,000 − 300,000 − 5,000 − 800,000 − 600,000 + 40,000 + 10,000
  net: 13295000,
  commissionAgents: [agent('c1', 'comm1', 800000, 200000)],
  sharingAgents: [agent('s1', 'share1', -700000, -100000), agent('s2', 'share2', 100000, 0)],
  creditAgents: [agent('k1', 'cred1', 40000, 0)],
  leftOut: [] as string[],
  unreadAgents: [] as string[],
  asOf: '2026-12-18T10:00:00.000Z',
}

const LINES = [
  'Deposits', 'Withdrawals', 'Withdrawals in progress', "Players' cash balance", "Players' referral balance",
  "Credit players' chips", 'Bonus released', 'Agent commission', 'Sharing agents P/L', 'Credit agents P/L',
  'Direct credit players P/L', 'Net',
]

function answer(np: Partial<typeof NP> | null, extra: Record<string, unknown> = {}) {
  mocks.useQuery.mockReturnValue({ data: np ? { dashboardNetPosition: { ...NP, ...np } } : undefined, loading: false, error: undefined, ...extra })
}

function mount() {
  render(<MemoryRouter><NetPositionCard /></MemoryRouter>)
  return screen.getByRole('region', { name: 'Net Position' })
}

/** The card's lines, by name: each line's `dt` starts with the line's name. */
function lineNames(card: HTMLElement): string[] {
  return [...card.querySelectorAll('dt')].map((dt) => dt.firstElementChild?.textContent ?? '')
}

function line(card: HTMLElement, name: string): HTMLElement {
  const dt = [...card.querySelectorAll('dt')].find((d) => d.firstElementChild?.textContent === name)
  assert.ok(dt?.parentElement, `line ${name}`)
  return dt.parentElement as HTMLElement
}

const valueOf = (row: HTMLElement) => row.querySelector('dd:last-of-type')?.textContent ?? ''

beforeEach(() => {
  vi.clearAllMocks()
  answer({})
})

afterEach(() => {
  cleanup()
  useModuleAccessStore.getState().setModulesOff([])
})

describe('NetPositionCard', () => {
  test('renders every line in order with Net from the server', () => {
    const card = mount()
    assert.deepEqual(lineNames(card), LINES)
    assert.equal(valueOf(line(card, 'Net')), 'INR 13295000')
    assert.equal(valueOf(line(card, 'Deposits')), 'INR 25000000')
    assert.ok(within(card).getByText("All time · from the site's start until now"))
    const [document, options] = mocks.useQuery.mock.calls[0]
    assert.equal(document, DASHBOARD_NET_POSITION_QUERY)
    assert.equal(options.pollInterval, 120000)
    assert.equal(options.errorPolicy, 'all')
  })

  test('the chips and bonus lines say Not counted in Net', () => {
    const card = mount()
    const chips = line(card, "Credit players' chips")
    assert.ok(chips.textContent?.includes("Not counted in Net. These are chips, not deposited money. Credit players' wins and losses are already counted in Credit agents P/L and Direct credit players P/L."), 'chips note')
    assert.equal(valueOf(chips), 'INR 70000')
    const bonus = line(card, 'Bonus released')
    assert.ok(bonus.textContent?.includes("Not counted in Net. Bonus that reached players' cash is already inside Withdrawals and Players' cash balance."), 'bonus note')
    assert.ok(bonus.textContent?.includes('Cash bonus INR 300000 · OTP INR 150000 · Bonus INR 50000'), 'bonus parts')
    assert.equal(valueOf(bonus), 'INR 500000')
    assert.ok(line(card, 'Direct credit players P/L').textContent?.includes('Settled outside the system'), 'direct credit note')
  })

  test('a pending agent amount shows its not-settled note', () => {
    const card = mount()
    assert.ok(line(card, 'Agent commission').textContent?.includes('INR 200000 of this is not settled yet'), 'commission pending')
    assert.ok(line(card, 'Sharing agents P/L').textContent?.includes('INR 100000 of this is not settled yet'), 'sharing pending')
    assert.ok(!line(card, 'Credit agents P/L').textContent?.includes('not settled'), 'credit has nothing pending')
  })

  test('a negative sharing line prints its minus', () => {
    const card = mount()
    assert.equal(valueOf(line(card, 'Sharing agents P/L')), '− INR 600000')
    assert.equal(valueOf(line(card, 'Withdrawals')), '− INR 10000000')
    assert.equal(valueOf(line(card, 'Agent commission')), '− INR 800000')
    assert.equal(valueOf(line(card, 'Credit agents P/L')), 'INR 40000')
  })

  test('with agents off and zero figures the agent lines are hidden', () => {
    useModuleAccessStore.getState().setModulesOff(['agents'])
    answer({ agentCommission: 0, agentCommissionPending: 0, sharingPL: 0, sharingPending: 0, creditChips: 0, directCreditPL: 0, commissionAgents: [], sharingAgents: [] })
    const card = mount()
    const names = lineNames(card)
    for (const hidden of ['Agent commission', 'Sharing agents P/L', "Credit players' chips", 'Direct credit players P/L']) {
      assert.ok(!names.includes(hidden), `hidden: ${hidden}`)
    }
    // A figure that is not 0 stays: the Net still counts it.
    assert.ok(names.includes('Credit agents P/L'), 'kept: Credit agents P/L')
  })

  test('clicking Sharing agents P/L lists the agents', () => {
    const card = mount()
    fireEvent.click(within(card).getByRole('button', { name: 'Sharing agents P/L' }))
    const dialog = screen.getByRole('dialog', { name: 'Sharing agents P/L' })
    const table = within(dialog).getByRole('table')
    assert.equal(within(table).getByRole('link', { name: 'share1' }).getAttribute('href'), '/agents/s1')
    const share1 = within(table).getByRole('link', { name: 'share1' }).closest('tr') as HTMLElement
    assert.ok(within(share1).getByText('− INR 700000'))
    assert.ok(within(share1).getByText('− INR 100000'))
    assert.ok(within(table).getByRole('link', { name: 'share2' }))
  })

  test('an error with no figures shows a notice; a whitelabel left out is named', () => {
    answer(null, { error: new Error('boom') })
    mount()
    assert.ok(screen.getByText('boom'))
    cleanup()
    answer({ leftOut: ['asiaclub'] })
    const card = mount()
    assert.ok(within(card).getByText(/asiaclub/))
  })

  test('agents that could not be read are named', () => {
    answer({ unreadAgents: ['share9 (Sharing)', 'cred4 (Credit)'] })
    const card = mount()
    const notice = within(card).getByText(/share9 \(Sharing\), cred4 \(Credit\)/)
    assert.ok(notice.textContent?.includes('not in their lines'), 'says the lines leave them out')
    cleanup()
    answer({})
    assert.ok(within(mount()).queryByText(/could not be read/) === null, 'no notice when every agent was read')
  })
})
