import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { ApolloLink, InMemoryCache, Observable, type FetchResult, type Operation } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { PageEyebrowProvider } from '@/shell/PageEyebrowContext'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { AGENT_PARENT, agentResponse, type AgentFixtureOptions } from '../../../test/agentPreviewData'
import CreatePage from './CreatePage'
import EditPage from './EditPage'

interface Creator { id: string; username: string; schemeType: string; levelIndex: number; allowedDomains: string[] }
const state = vi.hoisted(() => ({ allowed: true, agent: undefined as Creator | undefined, roles: [] as string[], success: vi.fn(), error: vi.fn(), guards: [] as unknown[] }))
vi.mock('@/shared/core/authStore', () => ({ useAuthStore: (selector: (value: { agent: typeof state.agent; roles: string[] }) => unknown) => selector({ agent: state.agent, roles: state.roles }) }))
vi.mock('@/shared/core/useWhitelabels', () => ({ useCurrentWhitelabel: () => ({ whitelabel: { id: 'wl-1' } }) }))
vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ getWhitelabelBaseCurrencyCode: () => 'USD' }) }))
vi.mock('@/shared/services/notification', () => ({ notify: { success: state.success, error: state.error } }))
vi.mock('@/shared/core/RBACGuard', () => ({ RBACGuard: ({ children, ...props }: { children: ReactNode }) => {
  state.guards.push(props); return state.allowed ? children : <div>Access denied</div>
} }))
let calls: { name: string; variables: Record<string, unknown>; silent?: boolean }[]
let options: AgentFixtureOptions
// Per-test answers that the shared fixture does not cover (a refused rate, a whitelabel with no sharing).
let override: ((operation: Operation) => FetchResult | undefined) | undefined
// Answers held back until the test releases them (a slow network): by operation name.
let held: Map<string, Array<() => void>>
const release = (name: string) => { for (const answer of held.get(name) ?? []) answer(); held.delete(name) }
let holding: Set<string>
function Location() { const location = useLocation(); return <output aria-label="Location">{location.pathname}</output> }
// The chips reads of the Scheme step (spec 2026-11-02 §7): the parent agent's free chips, or the whitelabel pool's.
let poolAvailable = 5000
function chipsAnswer(operation: Operation): FetchResult | undefined {
  const agents = (payload: Record<string, unknown>) => ({ data: { agents: { __typename: 'AgentsQuery', ...payload } } })
  if (operation.operationName === 'ChipPool') return agents({ chipPool: { __typename: 'ChipPool', currency: 'USD', creditLimit: 10000, used: 10000 - poolAvailable, available: poolAvailable } })
  if (operation.operationName === 'ChipAccount') return agents({ chipAccount: { __typename: 'ChipAccount', accountType: 'AGENT', id: String(operation.variables.accountId), username: 'parent_credit', name: null, status: 'ACTIVE', parentAgentId: null, playerType: null, currency: 'USD', creditReference: 0, balance: 800, exposure: 0, available: 800, downlineBalance: 0, refPnl: 800, downlineCount: 0 } })
  return undefined
}
function page(edit = false) {
  const link = new ApolloLink((operation) => new Observable((observer) => {
    calls.push({ name: operation.operationName, variables: JSON.parse(JSON.stringify(operation.variables)) as Record<string, unknown>, silent: operation.getContext().skipNotification === true })
    const answer = () => { observer.next(override?.(operation) ?? chipsAnswer(operation) ?? agentResponse(operation, options)); observer.complete() }
    if (holding.has(operation.operationName)) held.set(operation.operationName, [...(held.get(operation.operationName) ?? []), answer])
    else queueMicrotask(answer)
  }))
  return render(<MockedProvider link={link} cache={new InMemoryCache({ typePolicies: { Query: { fields: { agents: { merge: true } } } } })}>
    <MemoryRouter initialEntries={[edit ? '/agents/edit-1/edit' : '/agents/create']}><PageEyebrowProvider value="Agents">
      <Routes><Route path="/agents/create" element={<CreatePage />} /><Route path="/agents/:id/edit" element={<EditPage />} /><Route path="/agents" element={<div>Agent list</div>} /></Routes><Location />
    </PageEyebrowProvider></MemoryRouter></MockedProvider>)
}
beforeEach(() => { calls = []; options = {}; override = undefined; held = new Map(); holding = new Set(); poolAvailable = 5000; state.allowed = true; state.agent = undefined; state.roles = []; state.guards = []; vi.clearAllMocks() })
function change(label: string, value: string) { fireEvent.change(screen.getByLabelText(new RegExp(`^${label}\\s*\\*?$`)), { target: { value } }) }
afterEach(() => { useModuleAccessStore.getState().setModulesOff([]) })
const username = () => screen.getByLabelText('Username', { exact: false }) as HTMLInputElement
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create agent' }))
const update = () => fireEvent.click(screen.getByRole('button', { name: 'Update agent' }))
const inputOf = (name: string) => calls.find((call) => call.name === name)?.variables.input as Record<string, unknown>
/** Everything above the rates: the account, the scheme and one domain. Both cards are on the one page. */
function fillBasic(scheme = 'COMMISSION') {
  change('Username', 'agentone'); change('Password', 'fake-pass-1')
  if (scheme !== 'COMMISSION') fireEvent.click(screen.getByRole('radio', { name: scheme === 'CREDIT' ? 'Credit' : 'Sharing' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Sports' }))
}
describe('Agent Create/Edit, one page', () => {
  test('one page: no steps, no review, and only what the owner asked for', async () => {
    page()
    assert.ok(screen.getByRole('heading', { name: 'Agent Details' })); assert.ok(screen.getByRole('heading', { name: 'Scheme Configuration' }))
    assert.ok(screen.getByRole('button', { name: 'Create agent' })); assert.ok(screen.getByRole('button', { name: 'Cancel' }))
    for (const name of ['Next step', 'Previous']) assert.ok(screen.queryByRole('button', { name }) === null, name)
    assert.ok(screen.queryByRole('list', { name: 'Agent setup steps' }) === null, 'no steps')
    assert.ok(screen.queryByText(/^Step \d of \d$/) === null, 'no step counter')
    assert.ok(screen.queryByRole('heading', { name: 'Review Agent Details' }) === null)
    for (const label of [/Phone/, /Base Currency/, /Account Status/]) assert.ok(screen.queryByLabelText(label) === null, String(label))
    // What it asks for.
    assert.equal(username().required, true); assert.ok(screen.getByLabelText(/^Password\s*\*?$/))
    assert.deepEqual(screen.getAllByRole('radio').map((radio) => (radio as HTMLInputElement).value), ['SHARING', 'CREDIT', 'COMMISSION'])
    assert.ok(screen.getByRole('combobox', { name: 'Parent agent' }))
    assert.deepEqual(screen.getAllByRole('checkbox').map((box) => (box as HTMLInputElement).value), ['sports', 'casino', 'matka'])
    // The username box is not marked wrong before anything is typed.
    assert.equal(username().getAttribute('aria-invalid'), null)
    // A rate per allowed domain appears in Scheme Configuration as the domain is ticked.
    assert.ok(screen.getByText('Tick at least one Allowed Domain above: its rate is set here.'))
    assert.ok(screen.queryByLabelText(/Sports commission rate/) === null)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sports' }))
    assert.ok(await screen.findByLabelText(/Sports commission rate/))
    assert.ok(screen.queryByLabelText(/Casino commission rate/) === null)
  })
  test('the scheme decides what Scheme Configuration asks: hierarchy level, chips (no credit reference), tally', async () => {
    page(); fireEvent.click(screen.getByRole('checkbox', { name: 'Sports' }))
    // Commission: the cross-domain tally, no level (its hierarchy has no depth cap), no chips.
    assert.ok(screen.getByRole('switch', { name: 'Cross-Domain Tally' }))
    // Carry Forward Loss (owner 2026-12-14): COMMISSION only, and a new agent starts off.
    assert.equal(screen.getByRole('switch', { name: 'Carry Forward Loss' }).getAttribute('aria-checked'), 'false')
    assert.ok(screen.queryByLabelText(/^Hierarchy Level/) === null); assert.ok(screen.queryByLabelText(/^Credit reference/) === null)
    // Sharing: a level and share rates, no tally, no chips.
    fireEvent.click(screen.getByRole('radio', { name: 'Sharing' }))
    assert.ok(await screen.findByLabelText(/Sports sharing rate/)); assert.ok(screen.getByLabelText(/^Hierarchy Level/))
    assert.ok(screen.queryByRole('switch', { name: 'Cross-Domain Tally' }) === null); assert.ok(screen.queryByLabelText(/^Credit reference/) === null)
    assert.ok(screen.queryByRole('switch', { name: 'Carry Forward Loss' }) === null)
    // Credit: a level, share rates and the chips.
    fireEvent.click(screen.getByRole('radio', { name: 'Credit' }))
    assert.ok(await screen.findByLabelText(/^Opening chips/)); assert.ok(screen.getByLabelText(/^Hierarchy Level/))
    assert.ok(screen.queryByLabelText(/^Credit reference/) === null, 'owner 2026-12-13: no credit reference')
    assert.ok(screen.queryByRole('switch', { name: 'Cross-Domain Tally' }) === null)
    assert.ok(screen.queryByRole('switch', { name: 'Carry Forward Loss' }) === null)
  })
  test('the username box takes small letters and digits only: a space or an underscore does nothing, capitals become small', () => {
    page()
    change('Username', 'Agent One_7'); assert.equal(username().value, 'agentone7')
    change('Username', 'agent '); assert.equal(username().value, 'agent')
    const refused = (key: string, modifiers: Record<string, boolean> = {}) => !fireEvent.keyDown(username(), { key, ...modifiers })
    assert.equal(refused(' '), true, 'a space is refused'); assert.equal(refused('_'), true, 'an underscore is refused')
    assert.equal(refused('a'), false); assert.equal(refused('7'), false); assert.equal(refused('Backspace'), false); assert.equal(refused('v', { ctrlKey: true }), false)
  })
  test('a username that is already taken says so as soon as its box is left, and blocks Create', async () => {
    options.unavailable = true; page(); fillBasic(); change('Sports commission rate', '10')
    // Nothing is asked while typing: the lookup waits for the box to be left.
    assert.equal(calls.some((call) => call.name === 'CheckAgentUsernameAvailable'), false)
    fireEvent.blur(username()); await screen.findByText('Username unavailable')
    assert.deepEqual(calls.find((call) => call.name === 'CheckAgentUsernameAvailable')?.variables, { username: 'agentone' })
    assert.equal(calls.find((call) => call.name === 'CheckAgentUsernameAvailable')?.silent, true, 'the lookup raises no toast of its own')
    create(); await waitFor(() => assert.ok(screen.getByText('Username unavailable')))
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    // Typing again drops the old answer.
    options.unavailable = false; change('Username', 'agenttwo')
    await waitFor(() => assert.ok(screen.queryByText('Username unavailable') === null))
    create(); await screen.findByText('Agent list')
    assert.equal(inputOf('CreateAgent').username, 'agenttwo')
  })
  test('preserves the create guard, shows every missing field at once and keeps a refused form', async () => {
    options.failSave = true; page()
    assert.deepEqual(state.guards[0], { required: [{ domain: 'agents.create', actions: ['view', 'create'] }], bypassForAgents: true })
    create(); await screen.findByText('Username is required')
    assert.ok(screen.getByText('Please enter password')); assert.ok(screen.getByText('Select at least one domain'))
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    fillBasic(); create(); await screen.findByText('Please enter sports commission rate')
    change('Sports commission rate', '10'); create()
    await screen.findByText('Create refused')
    assert.equal(username().value, 'agentone')
    assert.equal((screen.getByLabelText(/Sports commission rate/) as HTMLInputElement).value, '10.00')
  })
  test('create sends exact root account and fractional commission input', async () => {
    page(); fillBasic(); change('Sports commission rate', '10')
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    create(); await screen.findByText('Agent list')
    // No phone and no status choice: a new agent is ACTIVE. The tally starts off (AGE-09): it used to be sent on
    // with no domain, which tallied nothing.
    assert.deepEqual(inputOf('CreateAgent'), { username: 'agentone', password: 'fake-pass-1', schemeType: 'COMMISSION', allowedDomains: ['sports'], status: 'ACTIVE', parentAgentId: null, levelIndex: 1, tallyEnabled: false, tallyDomains: [], carryForwardLoss: false, currency: 'USD' })
    const rate = inputOf('SetCommissionConfig')
    assert.equal(rate.agentId, 'created-1'); assert.equal(rate.commissionRate, 0.1); assert.equal(rate.domain, 'sports'); assert.equal(typeof rate.effectiveFrom, 'string')
  })
  test('credit creation retains zero sharing rate instead of dropping it', async () => {
    page(); fillBasic('CREDIT'); change('Sports sharing rate', '0')
    create(); await screen.findByText('Agent list')
    assert.equal(inputOf('SetSharingConfig').shareRate, 0); assert.equal(calls.some((call) => call.name === 'SetCommissionConfig'), false)
  })
  test('creator scheme/parent/domain restrictions and parent rate cap remain', async () => {
    state.agent = { ...AGENT_PARENT, username: AGENT_PARENT.username, levelIndex: 2 }
    page(); await screen.findByText('Only the selected parent\'s domains are available: sports')
    assert.ok(screen.queryByRole('radio') === null); assert.ok(screen.queryByRole('checkbox', { name: 'Casino' }) === null)
    assert.ok(screen.queryByRole('combobox', { name: 'Parent agent' }) === null, 'an agent creates under itself')
    fillBasic(); await waitFor(() => assert.ok(calls.some((call) => call.name === 'GetParentAgent')))
    const rate = await screen.findByLabelText('Sports commission rate', { exact: false }) as HTMLInputElement
    await waitFor(() => assert.equal(rate.getAttribute('aria-disabled'), null))
    // The parent's own rate (20%) is the most its sub-agent can be given.
    change('Sports commission rate', '25'); create(); await screen.findByText("Rate cannot exceed parent's rate (20.00%) for sports")
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    change('Sports commission rate', '10'); create(); await screen.findByText('Agent list')
    const input = inputOf('CreateAgent')
    assert.equal(input.parentAgentId, 'parent-1'); assert.equal(input.levelIndex, 3)
  })
  // Owner, 2026-11-19. In a browser, leaving the rate field (a click on Create leaves it) used to snap a rate
  // above its cap down to the cap without a word: 70 typed under a 60% parent was saved as 60. The number an
  // admin types for a share of money is never changed for them; the field says what is wrong and Create waits.
  const typeRate = (label: RegExp, value: string) => {
    const field = screen.getByLabelText(label) as HTMLInputElement
    fireEvent.focus(field); fireEvent.change(field, { target: { value } }); fireEvent.blur(field)
    return field
  }
  test("a rate typed above the parent's is not quietly lowered: it stays, says why, and blocks Create", async () => {
    state.agent = { ...AGENT_PARENT, username: AGENT_PARENT.username, levelIndex: 2 }
    page(); await screen.findByText('Only the selected parent\'s domains are available: sports')
    fillBasic()
    const rate = await screen.findByLabelText(/^Sports commission rate/) as HTMLInputElement
    await waitFor(() => assert.equal(rate.getAttribute('aria-disabled'), null))
    // The field says its limit and whose it is, once, in plain words.
    await screen.findByText("Up to 20.00%: the parent's rate.")
    assert.ok(screen.queryByText(/Allowed range/) === null)
    typeRate(/^Sports commission rate/, '25')
    await screen.findByText("Rate cannot exceed parent's rate (20.00%) for sports")
    assert.equal(rate.value, '25.00', 'what was typed is still there')
    assert.equal(rate.getAttribute('aria-invalid'), 'true')
    create(); await waitFor(() => assert.ok(screen.getByText("Rate cannot exceed parent's rate (20.00%) for sports")))
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    // Corrected by the admin, to the cap itself: accepted.
    typeRate(/^Sports commission rate/, '20')
    await waitFor(() => assert.ok(screen.queryByText("Rate cannot exceed parent's rate (20.00%) for sports") === null))
    create(); await screen.findByText('Agent list')
    assert.equal(inputOf('SetCommissionConfig').commissionRate, 0.2)
  })
  test('a rate above 100 or below 0 is refused in words, not changed to 100 or 0', async () => {
    page(); fillBasic()
    await screen.findByText('From 0 to 100%.')
    const rate = typeRate(/^Sports commission rate/, '150')
    await screen.findByText('Rate must be between 0 and 100')
    assert.equal(rate.value, '150.00')
    typeRate(/^Sports commission rate/, '-5')
    await waitFor(() => assert.equal(rate.value, '-5.00'))
    assert.ok(screen.getByText('Rate must be between 0 and 100'))
    create(); await waitFor(() => assert.ok(screen.getByText('Rate must be between 0 and 100')))
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    typeRate(/^Sports commission rate/, '100')
    await waitFor(() => assert.ok(screen.queryByText('Rate must be between 0 and 100') === null))
    create(); await screen.findByText('Agent list')
    assert.equal(inputOf('SetCommissionConfig').commissionRate, 1)
  })
  test("a root agent's share is capped by the whitelabel's sharing, and the message names the whitelabel, not a parent", async () => {
    state.roles = ['Whitelabel Admin']
    page(); fillBasic('SHARING')
    await screen.findByText("Up to 50.00%: the whitelabel's sharing.")
    const rate = typeRate(/^Sports sharing rate/, '60')
    await screen.findByText("Rate cannot exceed the whitelabel's sharing (50.00%) for sports")
    assert.equal(rate.value, '60.00')
    create(); await waitFor(() => assert.ok(screen.getByText("Rate cannot exceed the whitelabel's sharing (50.00%) for sports")))
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    typeRate(/^Sports sharing rate/, '50')
    await waitFor(() => assert.ok(screen.queryByText(/Rate cannot exceed/) === null))
    create(); await screen.findByText('Agent list')
    assert.equal(inputOf('SetSharingConfig').shareRate, 0.5)
  })
  test('an edited rate above the parent is refused the same way on the edit page', async () => {
    page(true); await screen.findByLabelText('Username', { exact: false })
    await screen.findByText("Up to 20.00%: the parent's rate.")
    const rate = typeRate(/^Sports commission rate/, '35')
    await screen.findByText("Rate cannot exceed parent's rate (20.00%) for sports")
    assert.equal(rate.value, '35.00')
    update(); await waitFor(() => assert.ok(screen.getByText("Rate cannot exceed parent's rate (20.00%) for sports")))
    assert.equal(calls.some((call) => call.name === 'UpdateAgent' || call.name === 'SetCommissionConfig'), false)
  })
  test("an admin's chosen parent: Create waits for that parent's rates, so no agent is created with a rate it would refuse", async () => {
    // The wizard hid this: the rates were typed a step after the parent was picked. On one page an admin can pick
    // a parent and press Create while its rates are still on their way; the agent was then created and its rate
    // refused, half set up.
    holding.add('GetParentAgent')
    page(); fillBasic('SHARING'); change('Sports sharing rate', '40')
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Parent agent' }), { key: 'ArrowDown' })
    fireEvent.click(await screen.findByRole('option', { name: /Parent partner/ }))
    await waitFor(() => assert.ok(held.has('GetParentAgent')))
    await screen.findByText("Please wait while we fetch the parent agent's rates to determine your maximum allowed rates.")
    create(); await screen.findByText('Waiting for parent rate limits')
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    // The parent's sports share is 50%: 40 is fine once that is known.
    release('GetParentAgent')
    await screen.findByText("Up to 50.00%: the parent's rate.")
    create(); await screen.findByText('Agent list')
    assert.equal(inputOf('CreateAgent').parentAgentId, 'parent-1'); assert.equal(inputOf('SetSharingConfig').shareRate, 0.4)
  })
  test("any admin's root agent is capped by the whitelabel's sharing, not only a whitelabel admin's", async () => {
    state.roles = ['Super Admin']
    page(); fillBasic('SHARING')
    await screen.findByText("Up to 50.00%: the whitelabel's sharing.")
    typeRate(/^Sports sharing rate/, '60')
    await screen.findByText("Rate cannot exceed the whitelabel's sharing (50.00%) for sports")
    create(); await waitFor(() => assert.ok(screen.getByText("Rate cannot exceed the whitelabel's sharing (50.00%) for sports")))
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
  })
  test('a Super Admin may give a root agent a share where the whitelabel has none, as the server allows', async () => {
    state.roles = ['Super Admin']
    override = (operation) => operation.operationName === 'GetWhitelabel' ? { data: { whitelabel: { __typename: 'Whitelabel', id: 'wl-1', sharingRates: [{ __typename: 'AgentDomainRate', domain: 'sports', rate: 0 }] } } } : undefined
    page(); fillBasic('SHARING')
    await screen.findByText('From 0 to 100%.')
    assert.ok(screen.queryByText(/Whitelabel has no sharing configured/) === null)
    change('Sports sharing rate', '10'); create(); await screen.findByText('Agent list')
  })
  test('an edit does not check a hierarchy level it does not show (a stored agent with none can still be saved)', async () => {
    options.scheme = 'SHARING'
    override = (operation) => operation.operationName === 'AgentProfile'
      ? { data: { agents: { __typename: 'AgentsQuery', agentProfile: { __typename: 'AgentAccount', id: 'edit-1', username: 'existing_agent', phone: null, schemeType: 'SHARING', allowedDomains: ['sports'], status: 'ACTIVE', parentAgentId: null, levelIndex: null, tallyEnabled: false, tallyDomains: [], commissionRates: [], sharingRates: [{ __typename: 'AgentDomainRate', domain: 'sports', rate: 10 }] } } } }
      : undefined
    page(true); await screen.findByLabelText('Username', { exact: false })
    assert.ok(screen.queryByLabelText(/^Hierarchy Level/) === null)
    update(); await screen.findByText('Agent list')
    assert.equal(inputOf('UpdateAgent').id, 'edit-1')
  })
  test('maximum sharing depth and denied edit start no queries', async () => {
    state.agent = { ...AGENT_PARENT, username: AGENT_PARENT.username, schemeType: 'SHARING', levelIndex: 4 }; const view = page()
    assert.ok(screen.getByText('Maximum hierarchy depth (4 levels) reached. You cannot create sub-agents.')); assert.equal(calls.length, 0)
    view.unmount(); state.agent = undefined; state.allowed = false; page(true); assert.ok(screen.getByText('Access denied')); assert.equal(calls.length, 0)
  })
  test('edit is one page too: it seeds percentage units and sends existing supported settings only', async () => {
    page(true); await screen.findByLabelText('Username', { exact: false })
    assert.ok(screen.getByRole('heading', { name: 'Agent Details' })); assert.ok(screen.getByRole('heading', { name: 'Scheme Configuration' }))
    for (const name of ['Next step', 'Previous']) assert.ok(screen.queryByRole('button', { name }) === null, name)
    assert.equal(username().disabled, true); assert.equal(username().value, 'existing_agent', 'an older name with an underscore is shown as it is')
    assert.ok(screen.queryByLabelText(/^Password/) === null); assert.ok(screen.queryByLabelText(/Phone/) === null)
    // The account status is set on this page only.
    assert.equal((screen.getByLabelText(/^Account Status/) as HTMLSelectElement).value, 'ACTIVE')
    assert.equal((screen.getByLabelText('Sports commission rate', { exact: false }) as HTMLInputElement).value, '10.00')
    update(); await screen.findByText('Agent list')
    assert.deepEqual(inputOf('UpdateAgent'), { id: 'edit-1', allowedDomains: ['sports'], status: 'ACTIVE', parentAgentId: 'parent-1', levelIndex: 3, tallyEnabled: false, tallyDomains: [], carryForwardLoss: true })
    // The rate is unchanged (10%), so it is not sent again (AGE-18): each re-send added an identical rate row.
    assert.equal(calls.some((call) => call.name === 'SetCommissionConfig'), false)
    assert.equal(calls.some((call) => call.name === 'CheckAgentUsernameAvailable'), false, 'a name that cannot change is not looked up')
  })
  test('a product switched off for the whitelabel is hidden on edit and saved back unchanged (owner 2026-12-10)', async () => {
    useModuleAccessStore.getState().setModulesOff(['matka'])
    override = (operation) => operation.operationName === 'AgentProfile'
      ? { data: { agents: { __typename: 'AgentsQuery', agentProfile: { __typename: 'AgentAccount', id: 'edit-1', username: 'existing_agent', phone: null, schemeType: 'COMMISSION', allowedDomains: ['sports', 'matka'], status: 'ACTIVE', parentAgentId: null, levelIndex: 1, tallyEnabled: false, tallyDomains: [], commissionRates: [{ __typename: 'AgentDomainRate', domain: 'sports', rate: 10 }], sharingRates: [] } } } }
      : undefined
    page(true); await screen.findByLabelText('Username', { exact: false })
    assert.equal(screen.queryByRole('checkbox', { name: 'Matka' }) === null, true, 'no Matka choice')
    assert.equal(screen.queryByLabelText('Matka commission rate', { exact: false }) === null, true, 'no Matka rate')
    assert.equal((screen.getByRole('checkbox', { name: 'Sports' }) as HTMLInputElement).checked, true)
    update(); await screen.findByText('Agent list')
    assert.deepEqual((inputOf('UpdateAgent') as { allowedDomains: string[] }).allowedDomains, ['sports', 'matka'])
    assert.equal(calls.some((call) => call.name === 'SetCommissionConfig'), false)
  })
  test('edit changes the account status', async () => {
    page(true); await screen.findByLabelText('Username', { exact: false })
    fireEvent.change(screen.getByLabelText(/^Account Status/), { target: { value: 'SUSPENDED' } })
    update(); await screen.findByText('Agent list')
    assert.equal(inputOf('UpdateAgent').status, 'SUSPENDED')
  })
  test('an existing agent can turn its final domain off and save with no new rate changes', async () => {
    page(true); await screen.findByLabelText('Username', { exact: false })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sports' }))
    await screen.findByText('All products disabled')
    update(); await screen.findByText('Agent list')
    assert.deepEqual((inputOf('UpdateAgent') as { allowedDomains: string[] }).allowedDomains, [])
    assert.equal(calls.some(call => call.name === 'SetCommissionConfig' || call.name === 'SetSharingConfig'), false)
  })
  test('a tally switched on with no domain stops Create until a domain is chosen (AGE-09)', async () => {
    page(); fillBasic(); change('Sports commission rate', '10')
    assert.equal(screen.getByRole('switch', { name: 'Cross-Domain Tally' }).getAttribute('aria-checked'), 'false', 'a new agent starts with the tally off')
    fireEvent.click(screen.getByRole('switch', { name: 'Cross-Domain Tally' }))
    create(); await screen.findByText('Select at least one domain to tally, or turn the tally off')
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
    create(); await screen.findByText('Agent list')
    const input = inputOf('CreateAgent')
    assert.equal(input.tallyEnabled, true); assert.deepEqual(input.tallyDomains, ['sports'])
  })
  test('Carry Forward Loss switched on at creation is sent on (owner 2026-12-14)', async () => {
    page(); fillBasic(); change('Sports commission rate', '10')
    fireEvent.click(screen.getByRole('switch', { name: 'Carry Forward Loss' }))
    assert.ok(screen.getByText(/last week's commission went below zero, that loss comes off this week's/))
    create(); await screen.findByText('Agent list')
    assert.equal(inputOf('CreateAgent').carryForwardLoss, true)
  })
  test('an admin sees the stored Carry Forward Loss on edit and can switch it off', async () => {
    page(true); await screen.findByLabelText('Username', { exact: false })
    const toggle = screen.getByRole('switch', { name: 'Carry Forward Loss' })
    assert.equal(toggle.getAttribute('aria-checked'), 'true')
    fireEvent.click(toggle)
    assert.ok(screen.getByText(/Every week stands alone/))
    update(); await screen.findByText('Agent list')
    assert.equal(inputOf('UpdateAgent').carryForwardLoss, false)
  })
  test('an agent creating a COMMISSION sub-agent cannot switch Carry Forward Loss: it is shown off and not sent', async () => {
    state.agent = { ...AGENT_PARENT, username: AGENT_PARENT.username, levelIndex: 2 }
    page(); await screen.findByText('Only the selected parent\'s domains are available: sports')
    assert.ok(screen.queryByRole('switch', { name: 'Carry Forward Loss' }) === null)
    assert.ok(screen.getByText(/Off\. Only an administrator can change Carry Forward Loss/))
    change('Username', 'agentone'); change('Password', 'fake-pass-1'); fireEvent.click(screen.getByRole('checkbox', { name: 'Sports' }))
    await waitFor(() => assert.equal(screen.getByLabelText('Sports commission rate', { exact: false }).getAttribute('aria-disabled'), null))
    change('Sports commission rate', '10'); create(); await screen.findByText('Agent list')
    assert.equal('carryForwardLoss' in inputOf('CreateAgent'), false)
  })
  test('the scheme is read-only on edit, and an edited commission rate can be lowered to 0', async () => {
    page(true); await screen.findByLabelText('Username', { exact: false })
    for (const radio of screen.getAllByRole('radio')) assert.equal((radio as HTMLInputElement).disabled, true)
    assert.equal((screen.getByRole('radio', { name: 'Commission' }) as HTMLInputElement).checked, true)
    assert.equal(screen.getByRole('switch', { name: 'Cross-Domain Tally' }).getAttribute('aria-checked'), 'false')
    change('Sports commission rate', '0'); update(); await screen.findByText('Agent list')
    assert.equal(inputOf('SetCommissionConfig').commissionRate, 0)
  })
  test('after a refused rate the retry sends every rate, so one changed back is not skipped as unchanged (AGE-18)', async () => {
    // One save can keep a rate and refuse another, and the page does not read the agent again: compared with the
    // record it loaded, a saved rate the admin then changes back would look unchanged and never be sent.
    let refuse = true
    override = (operation) => operation.operationName === 'SetCommissionConfig' && refuse ? { errors: [{ message: 'Rate above parent' }] } : undefined
    page(true); await screen.findByLabelText('Username', { exact: false })
    change('Sports commission rate', '12'); update()
    await waitFor(() => assert.equal(state.error.mock.calls.length, 1, 'the refused rate is reported'))
    refuse = false
    change('Sports commission rate', '10'); update(); await screen.findByText('Agent list')
    assert.deepEqual(calls.filter((call) => call.name === 'SetCommissionConfig').map((call) => (call.variables.input as Record<string, unknown>).commissionRate), [0.12, 0.1])
  })
  test('an admin can create a sub-agent under an active parent of the same scheme; the level follows the parent', async () => {
    page(); change('Username', 'agentone'); change('Password', 'fake-pass-1')
    fireEvent.click(screen.getByRole('radio', { name: 'Sharing' }))
    await waitFor(() => assert.ok(calls.some((call) => call.name === 'GetSharingAgentsForBasicInfo' && call.variables.schemeType === 'SHARING' && call.variables.status === 'ACTIVE')))
    // A top-level agent starts at L1; the level is still the admin's to pick.
    assert.equal((screen.getByLabelText(/^Hierarchy Level/) as HTMLSelectElement).value, '1')
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Parent agent' }), { key: 'ArrowDown' })
    fireEvent.click(await screen.findByRole('option', { name: /Parent partner/ }))
    await screen.findByText('Only the selected parent\'s domains are available: sports')
    assert.equal((screen.getByLabelText(/^Hierarchy Level/) as HTMLSelectElement).value, '3', 'one below its L2 parent')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sports' }))
    change('Sports sharing rate', '10'); create(); await screen.findByText('Agent list')
    const input = inputOf('CreateAgent')
    assert.equal(input.parentAgentId, 'parent-1'); assert.equal(input.levelIndex, 3); assert.equal(input.tallyEnabled, false)
  })
  test('the hierarchy level can be set by hand, below the parent only', async () => {
    page(); fillBasic('SHARING'); change('Sports sharing rate', '10')
    fireEvent.change(screen.getByLabelText(/^Hierarchy Level/), { target: { value: '2' } })
    create(); await screen.findByText('Agent list')
    assert.equal(inputOf('CreateAgent').levelIndex, 2); assert.equal(inputOf('CreateAgent').parentAgentId, null)
  })
  test('a CREDIT agent is created with opening chips from the pool and no credit reference', async () => {
    page(); fillBasic('CREDIT')
    // A root agent an admin creates takes its opening chips from the whitelabel pool.
    await screen.findByText(/Deposited from the whitelabel pool \(5000\.00 free\)/)
    change('Opening chips', '6000'); change('Sports sharing rate', '5'); create()
    await screen.findByText('Not enough chips: 5000.00 free')
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
    change('Opening chips', '1500'); create(); await screen.findByText('Agent list')
    const input = inputOf('CreateAgent')
    assert.equal('creditLimit' in input, false); assert.equal('creditReference' in input, false); assert.equal(input.openingChips, 1500)
    assert.equal(calls.some((call) => call.name === 'ChipPool'), true)
  })
  test('an admin creating a CREDIT agent under a parent gives no opening chips: that parent deposits them', async () => {
    page(); fillBasic('CREDIT')
    // At the root the pool's chips are offered and an amount is typed; then a parent is picked.
    await screen.findByText(/Deposited from the whitelabel pool \(5000\.00 free\)/)
    change('Opening chips', '1500')
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Parent agent' }), { key: 'ArrowDown' })
    fireEvent.click(await screen.findByRole('option', { name: /Parent partner/ }))
    await screen.findByText('Only the selected parent\'s domains are available: sports')
    await screen.findByText('The upline agent deposits chips after the account is created.')
    assert.ok(screen.queryByLabelText(/^Opening chips/) === null)
    change('Sports sharing rate', '10'); create(); await screen.findByText('Agent list')
    const input = inputOf('CreateAgent')
    assert.equal(input.parentAgentId, 'parent-1'); assert.equal('creditLimit' in input, false); assert.equal('openingChips' in input, false)
    // The parent's chips are not read for a deposit the admin cannot make.
    assert.equal(calls.some((call) => call.name === 'ChipAccount'), false)
  })
  test('a CREDIT agent gives its own new sub-agent opening chips from its own chips', async () => {
    state.agent = { ...AGENT_PARENT, username: AGENT_PARENT.username, schemeType: 'CREDIT', levelIndex: 2 }; options.scheme = 'CREDIT'
    page(); await screen.findByText('Only the selected parent\'s domains are available: sports')
    change('Username', 'agentone'); change('Password', 'fake-pass-1'); fireEvent.click(screen.getByRole('checkbox', { name: 'Sports' }))
    await screen.findByText(/Deposited from parent_credit's chips \(800\.00 free\)/)
    assert.ok(screen.queryByText('The upline agent deposits chips after the account is created.') === null)
    await waitFor(() => assert.equal(screen.getByLabelText('Sports sharing rate', { exact: false }).getAttribute('aria-disabled'), null))
    change('Opening chips', '500'); change('Sports sharing rate', '10'); create(); await screen.findByText('Agent list')
    const input = inputOf('CreateAgent')
    assert.equal(input.parentAgentId, 'parent-1'); assert.equal(input.levelIndex, 3); assert.equal(input.openingChips, 500)
    assert.equal(calls.find((call) => call.name === 'ChipAccount')?.variables.accountId, 'parent-1')
  })
  test('a refused rate keeps the created agent and a retry sends only the rate, never the create again', async () => {
    let refuse = true
    override = (operation) => operation.operationName === 'SetCommissionConfig' && refuse ? { errors: [{ message: 'Rate above parent' }] } : undefined
    page(); fillBasic(); change('Sports commission rate', '10'); create()
    await screen.findByRole('heading', { name: 'Finish Agent Setup' })
    assert.ok(screen.getByText(/The sports rate could not be saved: Rate above parent/))
    assert.equal(screen.getByRole('link', { name: 'Edit agent' }).getAttribute('href'), '/agents/created-1/edit')
    refuse = false; fireEvent.click(screen.getByRole('button', { name: 'Retry saving rates' })); await screen.findByText('Agent list')
    assert.equal(calls.filter((call) => call.name === 'CreateAgent').length, 1)
    assert.equal(calls.filter((call) => call.name === 'SetCommissionConfig').length, 2)
    assert.equal((calls.filter((call) => call.name === 'SetCommissionConfig')[1].variables.input as Record<string, unknown>).agentId, 'created-1')
  })
  test('a whitelabel domain with 0 sharing counts as unconfigured and blocks a root agent', async () => {
    state.roles = ['Whitelabel Admin']
    override = (operation) => operation.operationName === 'GetWhitelabel' ? { data: { whitelabel: { __typename: 'Whitelabel', id: 'wl-1', sharingRates: [{ __typename: 'AgentDomainRate', domain: 'sports', rate: 0 }] } } } : undefined
    page(); fillBasic('SHARING')
    await screen.findByText('Whitelabel has no sharing configured for sports. Cannot assign.')
    change('Sports sharing rate', '10'); create()
    await waitFor(() => assert.ok(screen.getAllByText(/Whitelabel has no sharing configured for sports/).length >= 2))
    assert.equal(calls.some((call) => call.name === 'CreateAgent'), false)
  })
  test('an agent edits a sub-agent without level, parent or tally, and cannot open its own edit', async () => {
    state.agent = { ...AGENT_PARENT, username: AGENT_PARENT.username, levelIndex: 2 }
    page(true); await screen.findByLabelText('Username', { exact: false })
    assert.equal(state.guards.length, 0)
    assert.ok(screen.queryByRole('switch', { name: 'Cross-Domain Tally' }) === null)
    assert.ok(screen.getByText(/Only an administrator can change the tally/))
    assert.ok(screen.queryByRole('switch', { name: 'Carry Forward Loss' }) === null)
    assert.ok(screen.getByText(/On\. Only an administrator can change Carry Forward Loss/))
    update(); await screen.findByText('Agent list')
    assert.deepEqual(inputOf('UpdateAgent'), { id: 'edit-1', allowedDomains: ['sports'], status: 'ACTIVE' })
  })
  test('an agent opening its own edit page is refused before any query', () => {
    state.agent = { ...AGENT_PARENT, id: 'edit-1', username: 'existing_agent', levelIndex: 3 }
    page(true); assert.ok(screen.getByText('You cannot edit your own account')); assert.equal(calls.length, 0)
  })
})
