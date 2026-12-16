/**
 * The drill-down modal: a DrillButton opens it with the figure's own title, pages through the rows 25 at a
 * time, sends a search to the server, and outside a DrilldownProvider (an agent's dashboard) the figure
 * stays plain text.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { useAuthStore } from '@/shared/core/authStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { useUIStore } from '@/shared/core/uiStore'
import { DrillButton, DrilldownProvider } from './DrilldownDialog'

/* The display currency's rate, so a test can tell a converted amount from one shown as it is. */
const currency = vi.hoisted(() => ({ rate: 1 }))
vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount * currency.rate,
    formatAmount: (amount: number, code?: string) => `${code ?? 'INR'} ${amount}`,
  }),
}))

afterEach(() => {
  cleanup()
  currency.rate = 1
})

/** "All whitelabels" rows: each names its whitelabel's currency, or none when the row cannot tell. */
let rowCurrencies: Array<string | null> | null = null

let asks: Array<Record<string, unknown>>

function reply(offset: number) {
  return {
    __typename: 'DashboardDrilldown', kind: 'bettors', title: 'Players who bet', subtitle: 'In the selected period',
    columns: [
      { __typename: 'DashboardDrillColumn', key: 'username', label: 'Player', kind: 'player' },
      { __typename: 'DashboardDrillColumn', key: 'agent', label: 'Agent', kind: 'agent' },
      { __typename: 'DashboardDrillColumn', key: 'staked', label: 'Staked', kind: 'money' },
      { __typename: 'DashboardDrillColumn', key: 'status', label: 'Status', kind: 'status' },
    ],
    rows: (rowCurrencies ?? [null]).map((code, index) => ({
      __typename: 'DashboardDrillRow', id: `r${offset}-${index}`, cells: [`player${offset + index}`, 'neha', '-250', 'active'],
      playerId: 10 + offset + index, agentId: 'agent-9', currency: code,
    })),
    total: 60,
    page: null,
  }
}

function mount(withProvider = true) {
  asks = []
  const link = new ApolloLink((operation) => new Observable((observer) => {
    asks.push(operation.variables)
    const timer = setTimeout(() => { observer.next({ data: { dashboardDrilldown: reply(Number(operation.variables.offset ?? 0)) } }); observer.complete() }, 1)
    return () => clearTimeout(timer)
  }))
  const button = <DrillButton drill={{ kind: 'bettors', title: 'Players Who Bet' }}>42</DrillButton>
  return render(
    <MemoryRouter>
      <ApolloProvider client={new ApolloClient({ link, cache: new InMemoryCache() })}>
        {withProvider ? <DrilldownProvider>{button}</DrilldownProvider> : button}
      </ApolloProvider>
    </MemoryRouter>,
  )
}

describe('DrilldownDialog', () => {
  test('opens with the figure title, links players and agents, and pages 25 at a time', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: '42' }))
    const dialog = await screen.findByRole('dialog', { name: 'Players Who Bet' })
    assert.equal((await within(dialog).findByRole('link', { name: 'player0' })).getAttribute('href'), '/players/profile/10')
    assert.equal(within(dialog).getByRole('link', { name: 'neha' }).getAttribute('href'), '/agents/agent-9')
    assert.ok(within(dialog).getByText('-INR 250'))
    assert.ok(screen.getByText('1–25 of 60'))
    assert.equal(asks[0].limit, 25)
    assert.equal(asks[0].offset, 0)

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await within(dialog).findByRole('link', { name: 'player25' })
    assert.equal(asks[asks.length - 1].offset, 25)
    assert.ok(screen.getByText('26–50 of 60'))
  })

  test('a search goes to the server and starts again from the first page', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: '42' }))
    await screen.findByRole('dialog', { name: 'Players Who Bet' })
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: 'rakesh' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    await waitFor(() => assert.equal(asks[asks.length - 1].search, 'rakesh'))
    assert.equal(asks[asks.length - 1].offset, 0)
  })

  test('a Super Admin in core mode sees the players without profile links core mode cannot open (PLA-05)', async () => {
    // Core mode's drill-downs span every whitelabel; its profile page reads the platform's own site ("Player not found").
    const ui = useUIStore.getState(); const roles = useAuthStore.getState().roles
    useAuthStore.setState({ roles: ['Super Admin'] }); useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
    try {
      const core = mount()
      fireEvent.click(screen.getByRole('button', { name: '42' }))
      const dialog = await screen.findByRole('dialog', { name: 'Players Who Bet' })
      assert.ok(await within(dialog).findByText('player0'))
      assert.ok(!within(dialog).queryByRole('link', { name: 'player0' }), 'no profile link in core mode')
      core.unmount()
      // With a whitelabel selected the profile opens in that site, so the name links again.
      useUIStore.setState({ directorMode: 'whitelabel', selectedWhitelabelId: 'grandwinn-com' })
      mount()
      fireEvent.click(screen.getByRole('button', { name: '42' }))
      const linked = await screen.findByRole('dialog', { name: 'Players Who Bet' })
      assert.equal((await within(linked).findByRole('link', { name: 'player0' })).getAttribute('href'), '/players/profile/10')
    } finally {
      useAuthStore.setState({ roles }); useUIStore.setState({ directorMode: ui.directorMode, selectedWhitelabelId: ui.selectedWhitelabelId })
    }
  })

  test('in core mode each row keeps its own whitelabel\'s currency: its symbol, no conversion', async () => {
    const ui = useUIStore.getState(); const roles = useAuthStore.getState().roles
    useAuthStore.setState({ roles: ['Super Admin'] }); useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
    currency.rate = 3
    rowCurrencies = ['USD', 'INR', null]
    try {
      mount()
      fireEvent.click(screen.getByRole('button', { name: '42' }))
      const dialog = await screen.findByRole('dialog', { name: 'Players Who Bet' })
      const amounts = (await within(dialog).findAllByRole('row')).slice(1).map((row) => within(row).getAllByRole('cell')[2].textContent)
      // Not converted (the rate is 3); a row that cannot tell its currency shows the bare amount, no guessed symbol.
      assert.deepEqual(amounts, ['-USD 250', '-INR 250', '-250'])
    } finally {
      rowCurrencies = null
      useAuthStore.setState({ roles }); useUIStore.setState({ directorMode: ui.directorMode, selectedWhitelabelId: ui.selectedWhitelabelId })
    }
  })

  test('for one whitelabel the amounts are converted into the display currency, as before', async () => {
    currency.rate = 3
    mount()
    fireEvent.click(screen.getByRole('button', { name: '42' }))
    const dialog = await screen.findByRole('dialog', { name: 'Players Who Bet' })
    assert.ok(await within(dialog).findByText('-INR 750'))
  })

  test('with agents switched off there is no agent column or agent search, and the other cells still line up', async () => {
    // The server sends its agent column whatever the whitelabel's switches (owner 2026-12-10: an off module shows nowhere).
    useModuleAccessStore.getState().setModulesOff(['agents'])
    try {
      mount()
      fireEvent.click(screen.getByRole('button', { name: '42' }))
      const dialog = await screen.findByRole('dialog', { name: 'Players Who Bet' })
      await within(dialog).findByRole('link', { name: 'player0' })
      const headers = within(dialog).getAllByRole('columnheader').map((th) => th.textContent ?? '')
      assert.deepEqual(headers, ['Player', 'Staked', 'Status'])
      assert.ok(within(dialog).queryByText('neha') === null, 'no agent name')
      assert.ok(within(dialog).queryByRole('link', { name: 'neha' }) === null, 'no agent link')
      // The cells after the dropped column keep their own values.
      assert.ok(within(dialog).getByText('-INR 250'), 'Staked keeps its value')
      assert.ok(within(dialog).getByText('active'), 'Status keeps its value')
      const search = within(dialog).getByRole('searchbox')
      assert.ok(!/agent/i.test(search.getAttribute('placeholder') ?? ''), `placeholder: ${search.getAttribute('placeholder')}`)
      assert.ok(within(dialog).queryByRole('searchbox', { name: /agent/i }) === null, 'the search label does not offer agents')
    } finally {
      useModuleAccessStore.getState().setModulesOff([])
    }
  })

  test('outside a provider the figure stays plain text', () => {
    mount(false)
    assert.equal(screen.queryByRole('button'), null)
    assert.ok(screen.getByText('42'))
  })
})
