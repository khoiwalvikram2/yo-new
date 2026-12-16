/**
 * Owner 2026-12-10: the global search shows nothing of a module the whitelabel switched off: not its category tile,
 * not its results (whatever the server returns), not its "See all". The Bets shortcut stays while any product is on.
 * A module switched on again comes back without a reload.
 */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/shared/core/authStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import type { GlobalSearchResult } from '@/lib/graphql/globalSearch'
import { GlobalSearch } from './GlobalSearch'

const harness = vi.hoisted(() => ({ data: undefined as GlobalSearchResult | undefined, search: vi.fn() }))
vi.mock('@apollo/client', async (original) => ({
  ...await original<typeof import('@apollo/client')>(),
  useLazyQuery: () => [harness.search, { data: harness.data, loading: false, error: undefined }],
}))
vi.mock('@/shell/usePageMatcher', () => ({ usePageMatcher: () => () => [] }))

type Item = GlobalSearchResult['globalSearch']['players'][number]
const item = (type: string, id: string, label: string, route: string): Item =>
  ({ id, type, label, subtitle: null, route, status: null, metadata: null, parentChain: null }) as Item
const empty = () => ({ players: [], agents: [], whitelabels: [], casinoGames: [], sports: [], vipMembers: [], matkas: [], referralCodes: [], bets: [], bonuses: [] })
function everything(): GlobalSearchResult {
  return { globalSearch: {
    ...empty(),
    players: [item('player', 'u1', 'Rohan player', '/players/profile/u1')],
    agents: [item('agent', 'a1', 'Rohan agent', '/agents/a1')],
    casinoGames: [item('casinoGame', 'g1', 'Rohan roulette', '/casino/management')],
    sports: [item('event', 'e1', 'Rohan cup', '/sports/event/e1')],
    matkas: [item('matka', 'm1', 'Rohan matka', '/matka/m1')],
    referralCodes: [item('referralCode', 'r1', 'ROHAN1', '/referrals')],
    bonuses: [item('bonus', 'b1', 'Rohan bonus', '/bonuses/b1')],
    bets: [item('bet', 'bet-search', 'Search bets: "Rohan"', '/bets?search=Rohan')],
  } } as GlobalSearchResult
}

function mount() {
  return render(<MemoryRouter><GlobalSearch isOpen onClose={() => {}} /></MemoryRouter>)
}
const query = (value: string) => fireEvent.change(screen.getByLabelText('Search anything'), { target: { value } })
const options = () => screen.getAllByRole('option').map((option) => option.textContent ?? '')
const has = (texts: string[], label: string) => texts.some((text) => text.includes(label))
const tile = (label: string) => screen.queryByRole('region', { name: 'Search across' })?.querySelector('strong') !== null &&
  Array.from(screen.getByRole('region', { name: 'Search across' }).querySelectorAll('strong')).some((s) => s.textContent === label)

beforeEach(() => {
  localStorage.removeItem('gd-global-search-recent')
  harness.data = everything()
  harness.search.mockReset().mockResolvedValue({ data: harness.data })
  useAuthStore.setState({ user: { id: '1', name: 'WL' } as never, agent: undefined, roles: ['Whitelabel Admin'], permissions: [{ domain: 'all', actions: ['*'] }] })
})
afterEach(() => { useModuleAccessStore.getState().setModulesOff([]) })

describe('results of a switched-off module', () => {
  test('are not listed, nor offered by See all, whatever the server sent', () => {
    useModuleAccessStore.getState().setModulesOff(['casino', 'bonuses', 'agents'])
    mount(); query('Rohan')
    const shown = options()
    for (const gone of ['Rohan roulette', 'Rohan bonus', 'Rohan agent']) assert.equal(has(shown, gone), false, `${gone} listed`)
    for (const kept of ['Rohan player', 'Rohan cup', 'Rohan matka', 'ROHAN1', 'Search bets']) assert.ok(has(shown, kept), `${kept} missing`)
    for (const name of ['See all Casino Games', 'See all Bonuses', 'See all Agents']) {
      assert.equal(screen.queryByRole('button', { name }) === null, true, name)
    }
    assert.equal(screen.queryByRole('button', { name: /^Casino Games \(/ }) === null, true, 'the category filter chip')
  })

  test('every product off: no sports, casino, matka or bets shortcut', () => {
    useModuleAccessStore.getState().setModulesOff(['sports', 'casino', 'matka'])
    mount(); query('Rohan')
    const shown = options()
    for (const gone of ['Rohan roulette', 'Rohan cup', 'Rohan matka', 'Search bets']) assert.equal(has(shown, gone), false, `${gone} listed`)
    assert.ok(has(shown, 'Rohan player'))
  })

  test('come back when the module is switched on again', () => {
    useModuleAccessStore.getState().setModulesOff(['referrals'])
    mount(); query('Rohan')
    assert.equal(has(options(), 'ROHAN1'), false)
    act(() => useModuleAccessStore.getState().setModulesOff([]))
    assert.ok(has(options(), 'ROHAN1'))
  })
})

describe('the categories the empty search offers', () => {
  test('leave out the off modules, also for an admin whose permission list is empty', () => {
    useAuthStore.setState({ permissions: [] })
    useModuleAccessStore.getState().setModulesOff(['matka', 'referrals'])
    mount()
    assert.equal(tile('Matka'), false)
    assert.equal(tile('Referrals'), false)
    assert.ok(tile('Players'))
    assert.ok(tile('Casino Games'))
  })

  test('keep Bets for a casino-bets reader while sports is off', () => {
    useAuthStore.setState({ permissions: [{ domain: 'casino.bets', actions: ['view'] }, { domain: 'players.list', actions: ['view'] }] })
    useModuleAccessStore.getState().setModulesOff(['sports'])
    mount()
    assert.ok(tile('Bets'))
    assert.equal(tile('Sports'), false)
  })

  test('an agent is not offered Agents while agents are off', () => {
    useAuthStore.setState({ user: undefined, roles: [], permissions: [], agent: { id: 'a1', status: 'ACTIVE', allowedDomains: ['sports'] } as never })
    useModuleAccessStore.getState().setModulesOff(['agents'])
    mount()
    assert.ok(tile('Players'))
    assert.equal(tile('Agents'), false)
  })
})
