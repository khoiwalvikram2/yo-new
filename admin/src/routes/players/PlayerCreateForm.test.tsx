import assert from 'node:assert/strict'
import { beforeEach, describe, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { ApolloLink, InMemoryCache, Observable, type FetchResult, type Operation } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PageEyebrowProvider } from '@/shell/PageEyebrowContext'
import { playerCreateResponse, type PlayerFixtureOptions } from '../../../test/playerCreatePreviewData'
import CreatePage from './CreatePage'
interface Creator { id: string; username: string; schemeType: string }
const VIP_UPDATE = [{ domain: 'players.vip', actions: ['view', 'update'] }]
const state = vi.hoisted(() => ({ allowed: true, agent: undefined as Creator | undefined, success: vi.fn(), error: vi.fn(), guard: [] as unknown[], permissions: [] as Array<{ domain: string; actions: string[] }> }))
vi.mock('@/shared/core/authStore', () => ({ useAuthStore: (selector: (value: { agent: typeof state.agent; roles: string[]; permissions: typeof state.permissions }) => unknown) => selector({ agent: state.agent, roles: [], permissions: state.permissions }) }))
vi.mock('@/shared/core/useWhitelabels', () => ({ useCurrentWhitelabel: () => ({ whitelabel: { id: 'default' } }) }))
vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ getWhitelabelBaseCurrencyCode: () => 'INR', getCurrencySymbol: () => '₹', formatAmount: (value: number) => `INR ${value.toFixed(2)}` }) }))
vi.mock('@/shared/core/RBACGuard', () => ({ RBACGuard: ({ children, ...props }: { children: ReactNode }) => { state.guard.push(props); return state.allowed ? children : <div>Access denied</div> } }))
vi.mock('@/shared/services/notification', () => ({ notify: { success: state.success, error: state.error } }))
let calls: { name: string; variables: Record<string, unknown>; silent?: boolean }[]
let options: PlayerFixtureOptions
// The agent's hierarchy, by parent id, answered for the sub-agent owner picker (AgentSubtreeChildren).
let subtree: Record<string, Array<{ id: string; username: string; schemeType: string; levelIndex: number; status: string }>>
function subtreeResponse(parentAgentId: string) {
  const items = (subtree[parentAgentId] ?? []).map((item) => ({ __typename: 'AgentAccount', ...item, parentAgentId }))
  return { data: { agents: { __typename: 'AgentsQuery', agentsPage: { __typename: 'AgentsPageResult', items } } } }
}
// The chips reads (spec 2026-11-02 §7): a CREDIT agent's own free chips, the whitelabel pool, and an agent the admin
// chose for a new agent credit player (600 free). The player fixture predates the chips API, so they are answered here.
function chipsResponse(operation: Operation): FetchResult | null {
  const agents = (payload: Record<string, unknown>) => ({ data: { agents: { __typename: 'AgentsQuery', ...payload } } })
  const account = (id: string, available: number) => ({ __typename: 'ChipAccount', accountType: 'AGENT', id, username: id, name: null, status: 'ACTIVE', parentAgentId: null, playerType: null, currency: 'INR', creditReference: 0, balance: available, exposure: 0, available, downlineBalance: 0, refPnl: available, downlineCount: 0 })
  if (operation.operationName === 'MyChipAccount') return agents({ myChipAccount: account('agent-1', 800) })
  if (operation.operationName === 'ChipPool') return agents({ chipPool: { __typename: 'ChipPool', currency: 'INR', creditLimit: 10000, used: 7000, available: 3000 } })
  if (operation.operationName === 'ChipAccount') return agents({ chipAccount: account(String(operation.variables.accountId), 600) })
  return null
}
function page() {
  const link = new ApolloLink((operation) => new Observable((observer) => {
    calls.push({ name: operation.operationName, variables: JSON.parse(JSON.stringify(operation.variables)) as Record<string, unknown>, silent: operation.getContext().skipNotification === true })
    queueMicrotask(() => {
      try { observer.next(operation.operationName === 'AgentSubtreeChildren' ? subtreeResponse(String(operation.variables.parentAgentId)) : chipsResponse(operation) ?? playerCreateResponse(operation, options)); observer.complete() }
      catch (error) { observer.error(error) }
    })
  }))
  return render(<MockedProvider link={link} cache={new InMemoryCache({ typePolicies: { Query: { fields: { agents: { merge: true } } } } })}><MemoryRouter initialEntries={['/players/create']}>
    <PageEyebrowProvider value="Players"><Routes><Route path="/players/create" element={<CreatePage />} /><Route path="/players" element={<div>Player list</div>} /></Routes></PageEyebrowProvider>
  </MemoryRouter></MockedProvider>)
}
beforeEach(() => { calls = []; options = {}; subtree = {}; state.allowed = true; state.agent = undefined; state.guard = []; state.permissions = VIP_UPDATE; vi.clearAllMocks() })
function change(label: string, value: string) { fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } }) }
// Everything the form requires of an admin: there is one page, so this is the whole of it.
function basic(username = 'alice99') {
  change('Full Name', 'Alice Example'); change('Username', username); change('Phone Number', '9876543210')
  fireEvent.change(screen.getByLabelText(/^Password\s*\*?$/), { target: { value: 'fake-pass-1' } })
}
function agentBasic(username = 'playera') {
  change('Full Name', 'Alice Example'); change('Username', username)
  // A CREDIT agent's form has no phone field.
  if (screen.queryByRole('textbox', { name: 'Phone' })) change('Phone', '9876543210')
  fireEvent.change(screen.getByLabelText(/^Password\s*\*?$/), { target: { value: 'fake-pass-1' } })
}
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create Player' }))
// The page shows no success banner of its own: an admin's Create is over when the form has started again, empty.
const created = () => waitFor(() => assert.ok(calls.some((call) => call.name === 'CreatePlayer') && (screen.getByRole('textbox', { name: 'Full Name' }) as HTMLInputElement).value === '', 'the player is created and the form starts over'))
const username = () => screen.getByRole('textbox', { name: 'Username' }) as HTMLInputElement
const inputOf = (name: string) => calls.find((call) => call.name === name)?.variables.input as Record<string, unknown>
async function choose(label: string, option: string | RegExp) {
  await waitFor(() => assert.equal((screen.getByRole('combobox', { name: label }) as HTMLInputElement).disabled, false))
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: option }))
}
describe('complete Player Create workflow', () => {
  test('admin denial skips all queries and required fields block Create', async () => {
    state.allowed = false; const view = page(); assert.ok(screen.getByText('Access denied')); assert.equal(calls.length, 0); view.unmount()
    state.allowed = true; page(); create()
    await screen.findByText('Please enter full name'); assert.deepEqual(state.guard[1], { required: [{ domain: 'players.create', actions: ['view', 'create'] }] })
    assert.ok(screen.getByText('Username is required')); assert.ok(screen.getByText('Password is required'))
    assert.equal(calls.some((call) => call.name === 'CreatePlayer'), false)
  })
  test('one page: no steps, no review, and nothing about betting, limits, status, currency, bonus, email or reset', () => {
    page()
    assert.ok(screen.getByRole('heading', { name: 'Player Details' }))
    assert.ok(screen.getByRole('button', { name: 'Create Player' }))
    for (const name of ['Next Step', 'Previous']) assert.ok(screen.queryByRole('button', { name }) === null, name)
    assert.ok(screen.queryByRole('list', { name: 'Player setup steps' }) === null, 'no steps')
    assert.ok(screen.queryByText(/^Step \d of \d$/) === null, 'no step counter')
    for (const heading of ['Account Settings', 'Betting Controls', 'Stake and Bet Limits', 'Betting Limits', 'Review Player Information', 'Sports Betting', 'Financial Settings']) {
      assert.ok(screen.queryByRole('heading', { name: heading }) === null, heading)
    }
    for (const label of [/Email/, /Risk Type/, /Currency/, /Account Status/, /Daily Stake Limit/, /Max Bet/]) assert.ok(screen.queryByLabelText(label) === null, String(label))
    assert.ok(screen.queryByRole('switch') === null, 'no switch: no visibility, bonus or reset toggles')
    // What it does ask for, in one card.
    for (const label of ['Full Name', 'Username', 'Phone Number']) assert.ok(screen.getByRole('textbox', { name: label }), label)
    assert.ok(screen.getByLabelText(/^Player Type/)); assert.ok(screen.getByLabelText(/^Password\s*\*?$/)); assert.ok(screen.getByRole('combobox', { name: 'VIP Tier' }))
    assert.equal(username().required, true)
  })
  test('the username box takes small letters and digits only: a space does nothing, capitals become small', () => {
    page()
    change('Username', 'Rahul Kumar_99'); assert.equal(username().value, 'rahulkumar99')
    change('Username', 'rahul '); assert.equal(username().value, 'rahul')
    change('Username', '   '); assert.equal(username().value, '')
    // The key itself is refused before it reaches the box, so the caret does not move either.
    const refused = (key: string, modifiers: Record<string, boolean> = {}) => !fireEvent.keyDown(username(), { key, ...modifiers })
    assert.equal(refused(' '), true, 'a space is refused'); assert.equal(refused('_'), true, 'an underscore is refused'); assert.equal(refused('-'), true)
    assert.equal(refused('a'), false); assert.equal(refused('7'), false)
    // A capital is put in small by the box itself, where the caret is (so React has nothing to rewrite).
    assert.equal(refused('R'), true, 'the capital key is handled by the box'); assert.equal(username().value, 'r')
    // Editing keys and shortcuts are left alone.
    for (const key of ['Backspace', 'Tab', 'ArrowLeft', 'Enter']) assert.equal(refused(key), false, key)
    assert.equal(refused('v', { ctrlKey: true }), false); assert.equal(refused('a', { metaKey: true }), false)
  })
  // In Chrome a paste reaches React's onBeforeInput with the whole pasted text, so refusing "a character that is
  // not a letter or a digit" there refused the whole paste: "john_doe", "Rahul Kumar" or "alice99 " pasted nothing
  // (seen in a real browser, 2026-11-19). A paste is cleaned and goes in where the caret is.
  test('a paste is cleaned and goes in where the caret is: "John_Doe 7" becomes "johndoe7"', () => {
    page()
    const box = username()
    fireEvent.paste(box, { clipboardData: { getData: () => 'John_Doe 7' } })
    assert.equal(box.value, 'johndoe7')
    fireEvent.change(box, { target: { value: 'rahul99' } }); box.setSelectionRange(5, 5)
    fireEvent.paste(box, { clipboardData: { getData: () => 'X y' } })
    assert.equal(box.value, 'rahulxy99'); assert.equal(box.selectionStart, 7, 'the caret is after what was pasted')
    // Nothing usable in it: nothing goes in.
    fireEvent.paste(box, { clipboardData: { getData: () => ' _-. ' } })
    assert.equal(box.value, 'rahulxy99')
  })
  test('a capital typed in the middle goes in small, where the caret is', () => {
    page()
    const box = username()
    fireEvent.change(box, { target: { value: 'rahul99' } }); box.setSelectionRange(5, 5)
    assert.equal(fireEvent.keyDown(box, { key: 'K', shiftKey: true }), false, 'the key itself is handled')
    assert.equal(box.value, 'rahulk99'); assert.equal(box.selectionStart, 6, 'the caret stays after the new letter')
  })
  test('a change that leaves the name as it was keeps the "taken" answer', async () => {
    options.takenUsernames = ['alice99']; page(); basic(); fireEvent.blur(username())
    await screen.findByText('This username is already taken')
    // A refused character that still reached the box (a phone keyboard): cleaned away, nothing changed.
    fireEvent.change(username(), { target: { value: 'alice99 ' } })
    assert.equal(username().value, 'alice99')
    assert.ok(screen.getByText('This username is already taken'), 'the answer still stands')
    create(); await waitFor(() => assert.ok(screen.getByText('This username is already taken')))
    assert.equal(calls.some((call) => call.name === 'CreatePlayer'), false)
  })
  test('a username that is already taken says so as soon as its box is left, and blocks Create until it is changed', async () => {
    options.takenUsernames = ['alice99']; page(); basic()
    // Nothing is asked while typing: the lookup waits for the box to be left.
    assert.equal(calls.some((call) => call.name === 'CheckUsernameAvailable'), false)
    fireEvent.blur(username())
    await screen.findByText('This username is already taken')
    assert.deepEqual(calls.find((call) => call.name === 'CheckUsernameAvailable')?.variables, { username: 'alice99' })
    assert.equal(username().getAttribute('aria-invalid'), 'true')
    create(); await waitFor(() => assert.ok(screen.getByText('This username is already taken')))
    assert.equal(calls.some((call) => call.name === 'CreatePlayer'), false)
    // Typing again clears the old answer; a free name is accepted when the box is left.
    change('Username', 'alice100'); await waitFor(() => assert.ok(screen.queryByText('This username is already taken') === null, 'the old answer is gone'))
    fireEvent.blur(username())
    await waitFor(() => assert.equal(calls.filter((call) => call.name === 'CheckUsernameAvailable').length, 2))
    await waitFor(() => assert.ok(screen.queryByText('Checking username…') === null))
    assert.equal(username().getAttribute('aria-invalid'), null)
    create(); await created()
    assert.equal(inputOf('CreatePlayer').username, 'alice100')
  })
  test('the lookup is a courtesy: when it cannot be made nothing is shown or toasted, and Create still goes to the server', async () => {
    options.usernameLookupFails = true; page(); basic(); fireEvent.blur(username())
    await waitFor(() => assert.ok(calls.some((call) => call.name === 'CheckUsernameAvailable')))
    await waitFor(() => assert.ok(screen.queryByText('Checking username…') === null))
    // The API client's error link toasts a failed read unless the read says it reports its own outcome.
    assert.equal(calls.find((call) => call.name === 'CheckUsernameAvailable')?.silent, true, 'the lookup is marked silent')
    assert.equal(username().getAttribute('aria-invalid'), null)
    assert.ok(screen.queryByText(/Cannot query field/) === null)
    create(); await created()
    assert.equal(inputOf('CreatePlayer').username, 'alice99')
  })
  test('a name too short to be looked up shows its own message and asks the server nothing', async () => {
    page(); change('Username', 'ab'); fireEvent.blur(username())
    await screen.findByText('Username must be at least 3 characters')
    assert.equal(calls.some((call) => call.name === 'CheckUsernameAvailable'), false)
  })
  test("the same username rules and lookup in an agent's form", async () => {
    state.agent = { id: 'agent-1', username: 'Partner', schemeType: 'SHARING' }; options.takenUsernames = ['playera']; page()
    agentBasic('Player_A'); assert.equal(username().value, 'playera')
    fireEvent.blur(username()); await screen.findByText('This username is already taken')
    create(); await waitFor(() => assert.ok(screen.getByText('This username is already taken')))
    assert.equal(calls.some((call) => call.name === 'CreatePlayerForAgent'), false)
  })
  test('after Create the page shows no success banner of its own; the form just starts over, ready to type', async () => {
    page(); basic(); create(); await created()
    // The button that was pressed is gone with the old form: focus goes to the first field, not to the page.
    await waitFor(() => assert.ok(document.activeElement === screen.getByLabelText(/^Player Type/), 'focus is on the Player Type field'))
    // The server's message reaches the admin as the API client's toast, not as a strip above the form.
    assert.ok(screen.queryByText('Player created successfully') === null)
    assert.ok(screen.queryByText(/created successfully/i) === null)
    assert.equal(username().value, '')
  })
  test("a CREDIT agent's player is asked for no phone: it signs in with its username", async () => {
    page()
    assert.ok(screen.getByRole('textbox', { name: 'Phone Number' })); assert.ok(screen.getByRole('combobox', { name: 'Dial Code' }))
    fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'AGENT_CREDIT' } })
    assert.ok(screen.queryByRole('textbox', { name: 'Phone Number' }) === null); assert.ok(screen.queryByRole('combobox', { name: 'Dial Code' }) === null)
    assert.ok(screen.getByText(/The player signs in with this username\./))
    change('Full Name', 'Alice Example'); change('Username', 'alice99')
    fireEvent.change(screen.getByLabelText(/^Password\s*\*?$/), { target: { value: 'fake-pass-1' } })
    await choose('Credit Agent', /Root partner/)
    create(); await created()
    assert.deepEqual(inputOf('CreatePlayer'), { name: 'Alice Example', username: 'alice99', password: 'fake-pass-1', playerType: 'AGENT_CREDIT', agentId: 'root-1', creditLimit: 0 })
    assert.equal(calls.some((call) => call.name === 'CheckPhoneAvailable'), false, 'no phone, no phone lookup')
  })
  test('every other player type still asks for the phone and requires it', async () => {
    page()
    for (const type of ['WHITELABEL_CREDIT', 'SHARING_AGENT_PLAYER', 'COMMISSION_AGENT_PLAYER', 'REGULAR']) {
      fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: type } })
      assert.ok(screen.getByRole('textbox', { name: 'Phone Number' }), type)
      assert.ok(screen.queryByText(/The player signs in with this username\./) === null, type)
    }
    // Back from a credit agent's player to a regular one: the phone is asked for again, and Create waits for it.
    fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'AGENT_CREDIT' } })
    fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'REGULAR' } })
    change('Full Name', 'Alice Example'); change('Username', 'alice99')
    fireEvent.change(screen.getByLabelText(/^Password\s*\*?$/), { target: { value: 'fake-pass-1' } })
    create(); await screen.findByText('Please enter phone number')
    assert.equal(calls.some((call) => call.name === 'CreatePlayer'), false)
  })
  test('without VIP update rights the tier field is hidden and no tier is sent', async () => {
    state.permissions = []
    page(); basic()
    assert.ok(screen.queryByRole('combobox', { name: 'VIP Tier' }) === null)
    assert.equal(calls.some((call) => call.name === 'VipTiersForPlayerCreate'), false)
    create(); await created()
    assert.equal('vipTierId' in inputOf('CreatePlayer'), false)
  })
  test('admin sends only what the form asks for, with the chosen VIP tier, and the form starts over after Create', async () => {
    page(); basic(); await choose('VIP Tier', 'Silver Rewards')
    assert.equal(calls.some((call) => call.name === 'CreatePlayer'), false)
    create(); await created()
    // No betting flags, limits, status, currency or bonus: the server settles them (the upline's controls).
    assert.deepEqual(inputOf('CreatePlayer'), { name: 'Alice Example', username: 'alice99', phone: '+919876543210', password: 'fake-pass-1', playerType: 'REGULAR', vipTierId: 'silver' })
    assert.equal((screen.getByRole('textbox', { name: 'Full Name' }) as HTMLInputElement).value, '')
    assert.equal(username().value, '')
  })
  test('a credit player has no VIP tier: the field goes and a tier already picked is dropped', async () => {
    page(); basic(); await choose('VIP Tier', 'Silver Rewards')
    fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'WHITELABEL_CREDIT' } })
    await waitFor(() => assert.ok(screen.queryByRole('combobox', { name: 'VIP Tier' }) === null))
    create(); await created()
    assert.equal('vipTierId' in inputOf('CreatePlayer'), false)
    assert.equal(inputOf('CreatePlayer').playerType, 'WHITELABEL_CREDIT')
  })
  test('agent selector lists active agents at every level and changes of type clear stale ownership', async () => {
    page(); basic(); fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'AGENT_CREDIT' } })
    // An agent's player needs its agent before it can be created.
    create(); await screen.findByText('Please select an agent')
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Credit Agent' }), { key: 'ArrowDown' })
    assert.ok(await screen.findByRole('option', { name: /Child partner/ }))
    fireEvent.click(screen.getByRole('option', { name: /Root partner/ }))
    // The chosen CREDIT agent's free chips arrive (they bound the opening chips).
    await screen.findByText(/Deposited from Root partner's chips \(600\.00 free\)/)
    fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'SHARING_AGENT_PLAYER' } })
    assert.equal((screen.getByRole('combobox', { name: 'Sharing Agent' }) as HTMLInputElement).value, '')
    assert.ok(calls.some((call) => call.name === 'CreditAgentsForPlayerCreate'))
    await waitFor(() => assert.ok(calls.some((call) => call.name === 'SharingAgentsForPlayerCreate')))
    assert.equal(calls.some((call) => call.name === 'CreatePlayer'), false)
  })
  test.each(['admin', 'agent'])('phone is marked invalid only for a real phone error in %s mode', async (mode) => {
    if (mode === 'agent') state.agent = { id: 'agent-1', username: 'Partner', schemeType: 'COMMISSION' }
    page()
    const label = mode === 'agent' ? 'Phone' : 'Phone Number'
    const phone = screen.getByRole('textbox', { name: label })
    assert.equal(phone.getAttribute('aria-invalid'), null)
    change(label, '9876543210')
    await waitFor(() => assert.ok(calls.some((call) => call.name === 'CheckPhoneAvailable')))
    await waitFor(() => assert.ok(screen.queryByText('Checking phone availability…') === null))
    assert.equal(phone.getAttribute('aria-invalid'), null)
    change(label, '12'); fireEvent.blur(phone)
    await screen.findByText(mode === 'agent' ? 'Please enter a valid 10-digit phone number' : 'Please enter a valid phone number')
    assert.equal(phone.getAttribute('aria-invalid'), 'true')
    change(label, '9876543210'); fireEvent.blur(phone)
    await waitFor(() => assert.equal(phone.getAttribute('aria-invalid'), null))
    assert.equal(calls.some((call) => call.name === 'CreatePlayer' || call.name === 'CreatePlayerForAgent'), false)
  })
  test('unavailable phones use the existing normalized query and block Create', async () => {
    options.unavailable = true; page(); basic(); await screen.findByText('Phone already registered')
    assert.deepEqual(calls.find((call) => call.name === 'CheckPhoneAvailable')?.variables, { phone: '+919876543210' })
    create(); await waitFor(() => assert.ok(screen.getByText('Phone already registered')))
    assert.equal(calls.some((call) => call.name === 'CreatePlayer'), false)
  })
  test('false-success admin responses keep the draft instead of clearing it', async () => {
    options.refused = true; page(); basic(); create()
    await screen.findByText('Create refused')
    // The reason is shown; a second, vaguer "Failed to create player" is not added on top of it.
    assert.equal(state.error.mock.calls.length, 0)
    assert.equal((screen.getByRole('textbox', { name: 'Full Name' }) as HTMLInputElement).value, 'Alice Example')
    assert.equal(username().value, 'alice99')
  })
  test.each(['CREDIT', 'SHARING', 'COMMISSION'])('agent %s defaults to itself as owner; the server derives type, controls, currency and bonus', async (scheme) => {
    state.agent = { id: 'agent-1', username: 'Partner', schemeType: scheme }; page()
    // No betting limits, bonus switch, email or financial settings in an agent's form either.
    for (const heading of ['Betting Limits', 'Financial Settings']) assert.ok(screen.queryByRole('heading', { name: heading }) === null, heading)
    // The player type in words, not its code.
    assert.ok(screen.getByText(new RegExp(`Player type: ${{ CREDIT: 'Agent Credit Player', SHARING: 'Sharing Agent Player', COMMISSION: 'Commission Agent Player' }[scheme]}\\.`)))
    assert.ok(screen.queryByText(/_PLAYER|AGENT_CREDIT/) === null)
    for (const label of [/Email/, /Max Bet/, /Daily Stake Limit/]) assert.ok(screen.queryByLabelText(label) === null, String(label))
    assert.ok(screen.queryByRole('switch') === null); assert.ok(screen.queryByRole('combobox', { name: 'VIP Tier' }) === null)
    // A CREDIT agent's player has no phone (it signs in with its username); the other two schemes ask for theirs.
    assert.equal(screen.queryByRole('textbox', { name: 'Phone' }) === null, scheme === 'CREDIT')
    assert.equal(screen.queryByText(/The player signs in with this username\./) !== null, scheme === 'CREDIT')
    agentBasic()
    create(); await screen.findByText('Player list')
    // The API client's notification link shows the server's success message; the page adds no second toast.
    assert.equal(state.success.mock.calls.length, 0)
    assert.deepEqual(inputOf('CreatePlayerForAgent'), { username: 'playera', password: 'fake-pass-1', name: 'Alice Example', agentId: 'agent-1', ...(scheme === 'CREDIT' ? { creditLimit: 0 } : { phone: '9876543210' }) })
    assert.ok(calls.some((call) => call.name === 'AgentSubtreeChildren' && call.variables.parentAgentId === 'agent-1'))
    assert.equal(state.guard.length, 0)
  })
  test("an admin gives an agent credit player a credit reference and opening chips out of its chosen agent's chips", async () => {
    page(); basic(); fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'WHITELABEL_CREDIT' } })
    // An amount typed for a whitelabel credit player (from the pool) is dropped once the type changes.
    await screen.findByText(/Deposited from the whitelabel pool/)
    change('Opening Chips', '400')
    fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'AGENT_CREDIT' } })
    // The fields wait for the CREDIT agent whose chips fund them (owner decision 2026-11-04).
    assert.ok(screen.queryByRole('textbox', { name: 'Credit Reference' }) === null)
    assert.ok(screen.queryByRole('textbox', { name: 'Opening Chips' }) === null)
    await choose('Credit Agent', /Child partner/)
    await screen.findByText(/^Optional\. Deposited from Child partner's chips \(600\.00 free\)\./)
    const agentRead = calls.findIndex((call) => call.name === 'ChipAccount' && call.variables.accountType === 'AGENT' && call.variables.accountId === 'child-1')
    assert.ok(agentRead >= 0, "the chosen agent's chips are read")
    assert.equal(calls.slice(agentRead).some((call) => call.name === 'ChipPool'), false, 'the pool is not read for an agent credit player')
    assert.equal((screen.getByRole('textbox', { name: 'Opening Chips' }) as HTMLInputElement).value, '')
    change('Credit Reference', '750'); change('Opening Chips', '900')
    create(); await screen.findByText('Not enough chips: 600.00 free')
    assert.equal(calls.some((call) => call.name === 'CreatePlayer'), false)
    change('Opening Chips', '500')
    create(); await created()
    const input = inputOf('CreatePlayer')
    assert.equal(input.agentId, 'child-1'); assert.equal(input.creditLimit, 750); assert.equal(input.playerType, 'AGENT_CREDIT'); assert.equal(input.openingChips, 500)
    // The phone typed while the type was still Regular is not sent for a CREDIT agent's player.
    assert.equal('phone' in input, false)
  })
  test('the credit reference and opening chips come only with a CREDIT parent: none for a sharing or commission agent player', async () => {
    page(); basic()
    for (const [type, label] of [['SHARING_AGENT_PLAYER', 'Sharing Agent'], ['COMMISSION_AGENT_PLAYER', 'Commission Agent']] as const) {
      fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: type } })
      await choose(label, /Root partner/)
      assert.ok(screen.queryByRole('textbox', { name: 'Credit Reference' }) === null, type)
      assert.ok(screen.queryByRole('textbox', { name: 'Opening Chips' }) === null, type)
    }
    assert.equal(calls.some((call) => call.name === 'ChipAccount' || call.name === 'ChipPool'), false, 'no chips read')
  })
  test('a whitelabel credit player takes its opening chips from the pool', async () => {
    page(); basic(); fireEvent.change(screen.getByLabelText(/^Player Type/), { target: { value: 'WHITELABEL_CREDIT' } })
    await screen.findByText(/Deposited from the whitelabel pool \(3000\.00 free\)/)
    change('Opening Chips', '1000')
    create(); await created()
    const input = inputOf('CreatePlayer')
    assert.equal(input.playerType, 'WHITELABEL_CREDIT'); assert.equal(input.openingChips, 1000); assert.equal(input.creditLimit, 0)
  })
  test('a CREDIT agent gives its own new player a credit reference and opening chips from its own chips', async () => {
    state.agent = { id: 'agent-1', username: 'Partner', schemeType: 'CREDIT' }; page()
    agentBasic()
    await screen.findByText(/Deposited from your chips \(800\.00 free\)/)
    change('Credit Reference', '2000'); change('Opening Chips', '900')
    create(); await screen.findByText('Not enough chips: 800.00 free')
    assert.equal(calls.some((call) => call.name === 'CreatePlayerForAgent'), false)
    change('Opening Chips', '500')
    create(); await screen.findByText('Player list')
    const input = inputOf('CreatePlayerForAgent')
    assert.equal(input.agentId, 'agent-1'); assert.equal(input.creditLimit, 2000); assert.equal(input.openingChips, 500)
  })
  test('an agent can create a player for an active sub-agent at any depth; suspended branches are not offered', async () => {
    subtree = {
      'agent-1': [{ id: 'sub-1', username: 'Sub one', schemeType: 'CREDIT', levelIndex: 2, status: 'ACTIVE' }, { id: 'sub-off', username: 'Sub suspended', schemeType: 'CREDIT', levelIndex: 2, status: 'SUSPENDED' }],
      'sub-1': [{ id: 'grand-1', username: 'Grand one', schemeType: 'CREDIT', levelIndex: 3, status: 'ACTIVE' }],
      'sub-off': [{ id: 'grand-off', username: 'Grand blocked', schemeType: 'CREDIT', levelIndex: 3, status: 'ACTIVE' }],
    }
    state.agent = { id: 'agent-1', username: 'Partner', schemeType: 'CREDIT' }; page()
    agentBasic()
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Player owner' }), { key: 'ArrowDown' })
    assert.ok(await screen.findByRole('option', { name: /Grand one/ }))
    assert.ok(screen.queryByRole('option', { name: /Sub suspended/ }) === null); assert.ok(screen.queryByRole('option', { name: /Grand blocked/ }) === null)
    fireEvent.click(screen.getByRole('option', { name: /Grand one/ }))
    assert.ok(screen.getByText('The player starts with no chips and a credit reference of 0. The upline agent deposits chips after the account is created.'))
    // Only the sub-agent moves its player's chips: no opening chips or credit reference from here.
    assert.ok(screen.queryByRole('textbox', { name: 'Opening Chips' }) === null)
    create(); await screen.findByText('Player list')
    const input = inputOf('CreatePlayerForAgent')
    assert.equal(input.agentId, 'grand-1'); assert.equal(input.creditLimit, 0); assert.equal('playerType' in input, false); assert.equal('openingChips' in input, false)
  })
})
