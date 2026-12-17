/**
 * The Players and Agents tabs as Bento tiles against stubbed replies: each tile draws its figure from its own answer,
 * a share of nothing says "—", the "When players bet" tile is for reporting or finance readers only, tiles with a
 * list behind them open it, and players and agents link to their pages.
 */
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { DrilldownContext, type DrillRequest } from './drilldownContext'
import { PlayersBento } from './bento/PlayersBento'
import { AgentsBento } from './bento/AgentsBento'
import { AGENTS, PLAYERS, RETENTION, mount } from './bentoFixtures'

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount,
    formatAmount: (amount: number) => `INR ${amount}`,
  }),
}))

const READER = [{ domain: 'players.list', actions: ['view'] }, { domain: 'reporting', actions: ['read'] }]
const PLAYERS_ONLY = [{ domain: 'players.list', actions: ['view'] }]
let saved = useAuthStore.getState().permissions
beforeEach(() => { saved = useAuthStore.getState().permissions; useAuthStore.setState({ permissions: READER }) })
afterEach(() => { cleanup(); useAuthStore.setState({ permissions: saved }) })

const tile = (name: string) => screen.getByRole('region', { name })
const button = (name: RegExp) => screen.getByRole('button', { name })

describe('Players Bento', () => {
  test('active players against the same point before, the funnel, stickiness and conversion', async () => {
    mount(<PlayersBento />)
    const active = await screen.findByRole('region', { name: 'Funnel' })
    assert.ok(within(active).getByText('40%'))
    // 1,000 players: 25 today, 75 earlier this week, 100 earlier in 30 days, 800 not in 30 days
    assert.ok(within(active).getByText('No bet in 30 days').closest('li')!.textContent!.includes('80%'))
    assert.ok(await screen.findByText('+8 · +25.0%'))
    assert.ok(within(tile('Lapsing')).getByText('6'))
    await screen.findByText('33%')
    assert.ok(screen.getByText('5 of 10 new'))
    assert.ok(screen.getByText('1 of 2'))
  })

  test('a reporting reader sees when players bet: the busiest hour and the weekday share', async () => {
    mount(<PlayersBento />)
    const when = await screen.findByRole('region', { name: 'When players bet' })
    assert.ok(within(when).getByText('21:00–22:00'))
    assert.ok(within(when).getByText('100% of all bets'))
    assert.ok(within(when).getByText('Sundays'))
    assert.ok(within(when).getByText('40% of all bets'))
    assert.ok(within(when).getByText('Quietest hour'))
    assert.ok(within(when).getByText('Last 30 days · IST'))
  })

  test('a role that sees players but not reporting or finance: no heatmap tile and no time query; bet counts, not stakes', async () => {
    useAuthStore.setState({ permissions: PLAYERS_ONLY })
    const { asked } = mount(<PlayersBento />)
    const top = await screen.findByRole('region', { name: 'Top stakers' })
    assert.ok(within(top).getByText('90 bets'))
    assert.equal(within(top).queryByText('INR 40000'), null)
    assert.equal(screen.queryByRole('region', { name: 'When players bet' }), null)
    assert.ok(!asked.some((a) => a.name === 'DashboardTimeTab'))
  })

  test('top stakers: the stake for a money reader, the name linked to the profile', async () => {
    mount(<PlayersBento />)
    const top = await screen.findByRole('region', { name: 'Top stakers' })
    assert.ok(within(top).getByText('INR 40000'))
    assert.equal(within(top).getByRole('link', { name: 'bigbet' }).getAttribute('href'), '/players/profile/7')
    assert.ok(within(top).getByText('neha'))
  })

  test('in core mode the top stakers are named without profile links core mode cannot open (PLA-05)', async () => {
    const ui = useUIStore.getState(); const roles = useAuthStore.getState().roles
    useAuthStore.setState({ roles: ['Super Admin'] }); useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
    try {
      mount(<PlayersBento />)
      const top = await screen.findByRole('region', { name: 'Top stakers' })
      assert.ok(within(top).getByText('bigbet'))
      assert.equal(within(top).queryAllByRole('link').length, 0)
    } finally {
      useAuthStore.setState({ roles }); useUIStore.setState({ directorMode: ui.directorMode, selectedWhitelabelId: ui.selectedWhitelabelId })
    }
  })

  test('a share whose base is 0 says "—", never 0%', async () => {
    mount(<PlayersBento />, { DashboardPlayerRetention: { dashboardPlayerRetention: { ...RETENTION, monthlyActive: 0, newPlayers: 0, newDepositors: 0, depositors: 0, repeatDepositors: 0 } } })
    await screen.findByText('0 of 0 new')
    assert.equal(screen.getAllByText('—').length, 3)
    assert.equal(screen.queryByText('0%'), null)
  })

  test('a tile whose answer failed is left out; the others stay', async () => {
    mount(<PlayersBento />, { DashboardPlayerRetention: {}, DashboardPace: {} })
    await screen.findByRole('region', { name: 'Top stakers' })
    await new Promise((r) => setTimeout(r, 20))
    for (const name of ['Stickiness', 'Lapsing', 'Active players']) assert.equal(screen.queryByRole('region', { name }), null, name)
  })

  test('tiles with a list behind them are one button each; funnel steps and mix parts open their lists', async () => {
    const opened: DrillRequest[] = []
    mount(<DrilldownContext.Provider value={(request) => { opened.push(request) }}><PlayersBento /></DrilldownContext.Provider>)
    fireEvent.click(await screen.findByRole('button', { name: /^Stickiness/ }))
    fireEvent.click(button(/^Sign-up to deposit/))
    fireEvent.click(button(/^Deposited twice\+/))
    fireEvent.click(within(tile('Active players')).getByRole('button', { name: '40' }))
    fireEvent.click(within(tile('Funnel')).getByRole('button', { name: '25' }))
    fireEvent.click(within(tile('Player mix')).getByRole('button', { name: 'Suspended' }))
    assert.deepEqual(opened, [
      { title: 'Bet today', kind: 'bettors', arg: 'today' },
      { title: 'New players', kind: 'players', arg: 'registered:period' },
      { title: 'Depositors', kind: 'depositors', arg: 'period' },
      { title: 'Active players', kind: 'bettors' },
      { title: 'Bet today', kind: 'bettors', arg: 'today' },
      { title: 'Suspended', kind: 'players', arg: 'status:suspended' },
    ])
  })

  test('the player mix names every part with its count and share', async () => {
    mount(<PlayersBento />)
    const mix = await screen.findByRole('region', { name: 'Player mix' })
    assert.ok(within(mix).getByText('90%'))
    assert.ok(within(mix).getByText('Commission agent players'))
    assert.ok(within(mix).getByRole('group', { name: 'Players by status: Active 900, Suspended 100. Left and right arrow keys read each part.' }))
  })

  test('the player mix reads out: arrow keys pick each part, its label gives the count and share; Escape clears', async () => {
    mount(<PlayersBento />)
    const mix = await screen.findByRole('region', { name: 'Player mix' })
    const bar = within(mix).getByRole('group', { name: /^Players by status/ })
    fireEvent.keyDown(bar, { key: 'ArrowRight' })
    assert.ok(within(mix).getByText('900 · 90%'))
    fireEvent.keyDown(bar, { key: 'ArrowRight' })
    assert.ok(within(mix).getByText('100 · 10%'))
    assert.ok(within(mix).getByText('Suspended: 100 · 10%'))
    fireEvent.keyDown(bar, { key: 'Escape' })
    assert.equal(within(mix).queryByText('100 · 10%'), null)
  })

  test('active players on the line chart, and the heatmap reads a cell: the busiest first, its bets and stake, then a step', async () => {
    mount(<PlayersBento />)
    const when = await screen.findByRole('region', { name: 'When players bet' })
    assert.ok(within(await screen.findByRole('region', { name: 'Active players' })).getByRole('group', { name: /^Players who bet per hour/ }))
    const grid = within(when).getByRole('group', { name: /^Bets by IST weekday and hour/ })
    fireEvent.keyDown(grid, { key: 'ArrowRight' })
    assert.ok(within(when).getByText('Sun · 21:00–22:00'))
    assert.ok(within(when).getByText('10 bets · INR 5800 staked'))
    fireEvent.keyDown(grid, { key: 'ArrowLeft' })
    assert.ok(within(when).getByText('0 bets · INR 0 staked'))
    fireEvent.keyDown(grid, { key: 'ArrowRight' })
    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    assert.ok(within(when).getByText('21:00–22:00 · all days'))
    fireEvent.keyDown(grid, { key: 'Escape' })
    assert.equal(within(when).queryByText(/ bets · /), null)
  })

  test('an empty period: no stakers says so', async () => {
    mount(<PlayersBento />, { DashboardPlayersTab: { dashboardPlayersTab: { ...PLAYERS, topStakers: [] } } })
    assert.ok(await screen.findByText('No bets in this period.'))
  })
})

describe('Agents Bento', () => {
  test('network, players under agents, commission by domain, settlement, top agents by GGR and the credit agents', async () => {
    const { asked } = mount(<AgentsBento />)
    await screen.findByRole('region', { name: 'Top agents by GGR' })
    assert.ok(screen.getByText('11 active · 1 suspended'))
    assert.ok(screen.getByText('75% of all players'))
    assert.ok(within(tile('Commission')).getByText('Sports 33% · Casino 67%'))
    assert.ok(within(tile('Settled')).getByText('2 settlements · 3 with a balance'))
    const board = tile('Top agents by GGR')
    const names = within(board).getAllByRole('link').map((a) => a.textContent)
    assert.deepEqual(names, ['ravi', 'neha'], 'most GGR first')
    assert.equal(within(board).getByRole('link', { name: 'neha' }).getAttribute('href'), '/agents/agent-1')
    assert.ok(within(board).getByText('sharing · suspended'))
    const credit = await screen.findByRole('link', { name: 'cagent' })
    assert.equal(credit.getAttribute('href'), '/agents/agent-2')
    assert.ok(screen.getByText('exposure INR 200'))
    assert.ok(screen.getByText('Now · 1 root agent'))
    assert.deepEqual(asked.find((a) => a.name === 'ChipDownline')?.variables, { parentAgentId: null, query: null, accountType: 'AGENT', offset: 0, limit: 5 })
  })

  test('the status note names inactive agents apart from suspended ones (DAS-AGENTS-TAB-SCHEME)', async () => {
    mount(<AgentsBento />, { DashboardAgentsTab: { dashboardAgentsTab: { ...AGENTS, network: { ...AGENTS.network, active: 9 } } } })
    assert.ok(await screen.findByText('9 active · 1 suspended · 2 inactive'))
  })

  test('the Agents and Their players tiles open their lists', async () => {
    const opened: DrillRequest[] = []
    mount(<DrilldownContext.Provider value={(request) => { opened.push(request) }}><AgentsBento /></DrilldownContext.Provider>)
    fireEvent.click(await screen.findByRole('button', { name: /^Agents/ }))
    fireEvent.click(button(/^Their players/))
    assert.deepEqual(opened, [
      { title: 'All agents', kind: 'agents' },
      { title: 'Players under agents', kind: 'players', arg: 'agent:any' },
    ])
  })

  test('no credit agents: no tile and no chips read', async () => {
    const { asked } = mount(<AgentsBento />, { DashboardAgentsTab: { dashboardAgentsTab: { ...AGENTS, network: { ...AGENTS.network, credit: 0 } } } })
    await screen.findByRole('region', { name: 'Top agents by GGR' })
    assert.equal(screen.queryByRole('region', { name: 'Credit agents' }), null)
    assert.ok(!asked.some((a) => a.name === 'ChipDownline'))
  })

  test('no agents: the empty state, no tiles', async () => {
    const network = { ...AGENTS.network, total: 0, active: 0, suspended: 0, sharing: 0, commission: 0, credit: 0, playersUnderAgents: 0 }
    mount(<AgentsBento />, { DashboardAgentsTab: { dashboardAgentsTab: { ...AGENTS, network, leaderboard: [], commissionTotal: 0, commissionByDomain: [] } } })
    assert.ok(await screen.findByText('No agents yet'))
    assert.equal(screen.queryByRole('region', { name: 'Top agents by GGR' }), null)
  })

  test('nothing posted: the commission tile says so instead of a split of nothing', async () => {
    mount(<AgentsBento />, { DashboardAgentsTab: { dashboardAgentsTab: { ...AGENTS, commissionTotal: 0, commissionByDomain: [], settlementsPosted: 0, settlementsAmount: 0 } } })
    assert.ok(await screen.findByText('Nothing posted to agent ledgers in this period'))
    assert.ok(screen.getByText('None posted · 3 with a balance'))
  })
})
