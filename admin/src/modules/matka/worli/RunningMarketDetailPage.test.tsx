/**
 * /matka/worli/:id mounted against MockedProvider and a MemoryRouter: the WorliInstance lookup (route id,
 * 5-second poll switched by Auto-refresh, skipped for a bad id), its two subscriptions (instance updates
 * refetch, new bets fill the live feed and raise one replacing toast), the redirects (a bad id at once, a
 * missing or failed session after two seconds), the matka.worli guards (page view/update, controls update),
 * every operator action with its reason prompt and payload (and a failed Resume, Set Message and Void keeping
 * their dialogs open, the suspend prompt's focus target), and the four tabs: the overview from WorliBook,
 * the book's filters, the bets with their search, bid-type variable, export notice and void, and the activity
 * log. The guards, formatters, toast, Dialog shell and the client's subscribe are stubs; the rest is real.
 */
import { beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { MockedProvider, type MockedResponse } from '@apollo/client/testing'
import type { DocumentNode } from 'graphql'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { PageEyebrowProvider } from '@/shell/PageEyebrowContext'
import {
  ADJUST_SUSPEND_WORLI,
  PAUSE_WORLI,
  RESUME_WORLI,
  SET_MESSAGE_WORLI,
  UNLOCK_WORLI,
  VOID_BET,
  WORLI_ACTIVITY,
  WORLI_BETS,
  WORLI_BET_CREATED,
  WORLI_BOOK,
  WORLI_INSTANCE,
  WORLI_INSTANCE_UPDATED,
} from './gql'
import RunningMarketDetailPage from './RunningMarketDetailPage'

interface SubscriptionCall {
  query: unknown
  variables: Record<string, unknown>
  /** Set only when the page passes one (skipNotification would silence the error link's toast). */
  context?: unknown
  observer?: { next: (value: unknown) => void }
  closed: boolean
}

const apollo = vi.hoisted(() => ({
  queries: [] as Array<{ query: unknown; options: Record<string, unknown> }>,
  subscriptions: [] as SubscriptionCall[],
}))

const rbac = vi.hoisted(() => ({
  denied: new Set<string>(),
  calls: [] as Array<Array<{ domain: string; actions: string[] }>>,
}))

const feedback = vi.hoisted(() => ({
  toasts: [] as Array<Record<string, unknown>>,
  dismissed: [] as number[],
  next: 1,
}))

const server = vi.hoisted(() => ({ lookups: 0, bets: [] as Array<Record<string, unknown>>, sent: [] as Array<Record<string, unknown>> }))

/* The restoreFocusTo each open Dialog was given, by title: the stub cannot move focus, so the tests check the
   trigger the real Overlay would return focus to. */
const dialogs = vi.hoisted(() => ({ restoreFocusTo: new Map<string, { readonly current: HTMLElement | null } | undefined>() }))

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  const client = {
    subscribe: ({ query, variables, context }: { query: unknown; variables: Record<string, unknown>; context?: unknown }) => {
      const call: SubscriptionCall = { query, variables, closed: false, ...(context === undefined ? {} : { context }) }
      apollo.subscriptions.push(call)
      return {
        subscribe: (observer: { next: (value: unknown) => void }) => {
          call.observer = observer
          return {
            unsubscribe: () => {
              call.closed = true
            },
          }
        },
      }
    },
  }
  return {
    ...actual,
    useQuery: (...args: Parameters<typeof actual.useQuery>) => {
      apollo.queries.push({ query: args[0], options: args[1] as Record<string, unknown> })
      return actual.useQuery(...args)
    },
    useApolloClient: () => client,
  }
})

vi.mock('@/shared/core/RBACGuard', () => ({
  RBACGuard: ({
    required,
    children,
  }: {
    required: Array<{ domain: string; actions: string[] }>
    children: ReactNode
  }) => {
    rbac.calls.push(required)
    const allowed = required.every((req) => req.actions.some((action) => !rbac.denied.has(`${req.domain}:${action}`)))
    return allowed ? <>{children}</> : <div role="alert">Access denied</div>
  },
}))

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    formatAmount: (amount: number) => `₹${amount.toFixed(2)}`,
    convertFromWhitelabelCurrency: (amount: number) => amount,
    getCurrencySymbol: () => '₹',
  }),
}))

vi.mock('@/shared/core/useFormatDate', () => ({
  useFormatDate: () => ({
    formatDate: (value: string, pattern = 'default') => `${pattern}|${value}`,
    formatTime: (value: string, pattern = 'default') => `${pattern}@${value}`,
    formatDateTime: (value: string, pattern = 'default') => `${pattern}#${value}`,
  }),
}))

vi.mock('@/ui/components/toast', () => ({
  toast: Object.assign(
    (options: Record<string, unknown>) => {
      feedback.toasts.push(options)
      return feedback.next++
    },
    {
      dismiss: (id: number) => {
        feedback.dismissed.push(id)
      },
    },
  ),
}))

vi.mock('@/ui/components/Dialog', () => ({
  Dialog: ({
    open,
    onOpenChange,
    title,
    children,
    footer,
    restoreFocusTo,
  }: {
    open: boolean
    onOpenChange: (open: boolean) => void
    title: ReactNode
    children: ReactNode
    footer?: ReactNode
    restoreFocusTo?: { readonly current: HTMLElement | null }
  }) => {
    if (!open) return null
    if (typeof title === 'string') dialogs.restoreFocusTo.set(title, restoreFocusTo)
    return (
      <div role="dialog" aria-label={typeof title === 'string' ? title : undefined}>
        <h2>{title}</h2>
        <button type="button" onClick={() => onOpenChange(false)}>Close dialog</button>
        {children}
        {footer ? <footer>{footer}</footer> : null}
      </div>
    )
  },
}))

const ID = '3f2b8c1e-9a4d-4e6b-8c2f-1a2b3c4d5e6f'

const INSTANCE = {
  id: ID,
  marketId: 'mkt-kalyan-0001',
  marketName: 'Kalyan Worli',
  runDate: '2026-10-07',
  side: 'OPEN',
  status: 'OPEN',
  scheduledOpenAt: '2026-10-07T04:00:00.000Z',
  scheduledLockAt: '2099-10-07T05:30:00.000Z',
  scheduledCloseAt: '2099-10-07T06:00:00.000Z',
  operatorMessage: null as string | null,
  canUnlock: false,
  counters: {
    betCount: 1234,
    totalStakeMinor: 1234560,
    exposureTotalMinor: 12000000,
    worstOutcomeKey: '128',
    worstOutcomePlMinor: -250050,
  },
  bidRulesVersionId: 'rules-v2-abcdef',
}

const BOOK = {
  totalStakeMinor: 500000,
  groups: [
    {
      bidType: 'SINGLE',
      items: [
        { selection: '1', betCount: 2, plMinor: -5000 },
        { selection: '2', betCount: 120, plMinor: 300 },
        { selection: '12', betCount: 1, plMinor: -90000 },
      ],
    },
    {
      bidType: 'JODI',
      items: [
        { selection: '21', betCount: 4, plMinor: 0 },
        { selection: '67', betCount: 5, plMinor: -60000 },
      ],
    },
  ],
}

const bet = (patch: Record<string, unknown>) => ({
  id: 'bet-1',
  userId: 'user-abcdefghijkl',
  bidType: 'SP',
  betNumbers: '128',
  betAmount: 100,
  payoutMultiplier: 9.5,
  potentialWin: 950,
  status: 'ACTIVE',
  currency: 'INR',
  createdAt: '2026-10-07T05:00:00.000Z',
  ...patch,
})

const BETS = [
  bet({}),
  bet({ id: 'bet-2', userId: 'user-zzzzzzzz', bidType: 'JODI', betNumbers: '45', status: 'VOID' }),
]

function instanceMock(patch: Partial<typeof INSTANCE> = {}): MockedResponse {
  return {
    request: { query: WORLI_INSTANCE, variables: { id: ID } },
    maxUsageCount: Number.POSITIVE_INFINITY,
    result: () => {
      server.lookups += 1
      return { data: { worliInstance: { ...INSTANCE, ...patch } } }
    },
  }
}

const bookMock: MockedResponse = {
  request: { query: WORLI_BOOK, variables: { instanceId: ID, side: 'OPEN' } },
  maxUsageCount: Number.POSITIVE_INFINITY,
  result: { data: { worliBook: BOOK } },
}

function betsMock(filters?: Record<string, unknown>, items = BETS): MockedResponse {
  return {
    request: { query: WORLI_BETS },
    variableMatcher: value => value.instanceId === ID && value.filters?.bidType === filters?.bidType,
    maxUsageCount: Number.POSITIVE_INFINITY,
    result: (value) => {
      server.bets.push(value)
      const matching = items.filter(row => !value.filters?.search || [row.userId,row.betNumbers].some(v => String(v).toLowerCase().includes(value.filters.search.toLowerCase())))
      return { data: { worliBets: { total: matching.length, items: matching } } }
    },
  }
}

const activityMock: MockedResponse = {
  request: { query: WORLI_ACTIVITY, variables: { instanceId: ID } },
  maxUsageCount: Number.POSITIVE_INFINITY,
  result: {
    data: {
      worliActivity: [
        { id: 'a2', action: 'LOCK', reason: 'Exposure too high', actorId: 'admin-7', createdAt: '2026-10-07T05:10:00.000Z' },
        { id: 'a1', action: 'MESSAGE', reason: null, actorId: 'admin-3', createdAt: '2026-10-07T05:00:00.000Z' },
      ],
    },
  },
}

function mutationMock(query: DocumentNode, field: string, variables: Record<string, unknown>): MockedResponse {
  return {
    request: { query, variables },
    result: () => {
      server.sent.push({ field, ...variables })
      return { data: { [field]: { success: true, message: 'Done' } } }
    },
  }
}

function renderPage(mocks: MockedResponse[], id = ID) {
  return render(
    <MemoryRouter initialEntries={[`/matka/worli/${id}`]}>
      <MockedProvider mocks={mocks} addTypename={false}>
        <PageEyebrowProvider value="Trading">
          <Routes>
            <Route path="/matka/worli/:id" element={<RunningMarketDetailPage />} />
            <Route path="/matka/worli" element={<p>Worli list route</p>} />
          </Routes>
        </PageEyebrowProvider>
      </MockedProvider>
    </MemoryRouter>,
  )
}

const BASE_MOCKS = () => [instanceMock(), bookMock, betsMock(), activityMock]

function optionsFor(query: unknown) {
  const calls = apollo.queries.filter((call) => call.query === query)
  return calls[calls.length - 1]?.options
}

function statValue(label: string) {
  const group = within(screen.getByRole('group', { name: 'Session statistics' }))
  return (group.getByText(label).nextElementSibling as HTMLElement).textContent
}

function statNote(label: string) {
  const group = within(screen.getByRole('group', { name: 'Session statistics' }))
  return (group.getByText(label).parentElement as HTMLElement).lastElementChild?.textContent
}

async function ready() {
  await screen.findByRole('heading', { level: 1, name: 'Kalyan Worli' })
}

/* Elements are compared by identity: a node:assert diff of a jsdom element can exhaust the worker. */
function assertAbsent(element: Element | null, what = 'element') {
  assert.ok(element === null, `${what} should be absent`)
}

/** The tone of the live notice whose title is `title`: its CSS-module class (_warn_..., _error_...). */
function noticeTone(title: string) {
  const classes = [...(screen.getByText(title).closest('[role="status"]')?.classList ?? [])]
  return ['warn', 'error', 'info', 'ok'].find((tone) => classes.some((cls) => cls.includes(`_${tone}_`))) ?? 'neutral'
}
beforeEach(() => {
  apollo.queries.length = 0
  apollo.subscriptions.length = 0
  rbac.denied = new Set()
  rbac.calls.length = 0
  feedback.toasts.length = 0
  feedback.dismissed.length = 0
  server.lookups = 0
  server.bets.length = 0
  server.sent.length = 0
  dialogs.restoreFocusTo.clear()
})

describe('RunningMarketDetailPage', () => {
  test('loads the session by route id and renders the header, stats, times, controls and overview', async () => {
    renderPage(BASE_MOCKS())
    assert.ok(screen.getByText('Loading market details...'))
    await ready()

    assert.deepEqual(optionsFor(WORLI_INSTANCE), { variables: { id: ID }, pollInterval: 5000, skip: false })
    assert.deepEqual(rbac.calls[0], [{ domain: 'matka.worli', actions: ['view', 'update'] }])
    assert.ok(rbac.calls.some((call) => JSON.stringify(call) === JSON.stringify([{ domain: 'matka.worli', actions: ['update'] }])))
    assert.equal(screen.getAllByRole('heading', { level: 1 }).length, 1)
    assert.ok(screen.queryByText('Trading') === null)
    assert.equal(screen.getByRole('link', { name: 'Back' }).getAttribute('href'), '/matka/worli')
    assert.ok(screen.getByText('Open session'))
    // The run date shows in the header and in the Market Summary.
    assert.equal(screen.getAllByText('dd MMM yyyy|2026-10-07').length, 2)
    assert.ok(screen.getByText('3f2b8c1e...'))
    assert.match(
      screen.getByText((_, el) => el?.tagName === 'SPAN' && /^\d{2,}:\d{2}:\d{2}$/.test(el.textContent ?? '')).textContent ?? '',
      /^\d{2,}:\d{2}:\d{2}$/,
    )

    assert.equal(statValue('Total bets'), '1,234')
    assert.equal(statNote('Total bets'), 'Live · Active betting')
    assert.equal(statValue('Total stakes'), '₹12,345.60')
    assert.equal(statNote('Total stakes'), 'Avg: ₹10.00')
    assert.equal(statValue('Exposure risk'), '₹120,000.00')
    assert.equal(statNote('Exposure risk'), 'Critical')
    assert.equal(statValue('Worst outcome'), '128')
    assert.equal(statNote('Worst outcome'), '-₹2500.50')

    const timesCard = screen.getByRole('heading', { level: 2, name: 'Session times' }).closest('section') as HTMLElement
    const times = within(within(timesCard).getByRole('list'))
    assert.ok(times.getByText('h:mm a@2026-10-07T04:00:00.000Z'))
    assert.ok(times.getByText('h:mm a@2099-10-07T05:30:00.000Z'))
    assert.ok(times.getByText('h:mm a@2099-10-07T06:00:00.000Z'))

    assert.ok(screen.getByRole('heading', { level: 2, name: 'Operator controls' }))
    for (const name of ['Pause', 'Resume', 'Lock Now', 'Close Now', 'Set Message', 'Adjust Suspend Minutes']) {
      assert.ok(screen.getByRole('button', { name }))
    }
    // An open session has nothing to unlock.
    assertAbsent(screen.queryByRole('button', { name: 'Unlock' }), 'Unlock')

    // The overview tab's book-backed cards.
    await screen.findByRole('heading', { level: 2, name: 'Bid type distribution' })
    const summary = within(screen.getByRole('heading', { level: 2, name: 'Market summary' }).closest('section') as HTMLElement)
    assert.ok(summary.getByText('mkt-kalyan-0001'))
    assert.ok(summary.getByText('rules-v2'))
    const risks = within(screen.getByRole('heading', { level: 2, name: 'Top risk selections' }).closest('section') as HTMLElement)
    const riskRows = risks.getAllByRole('listitem')
    assert.equal(riskRows.length, 3)
    assert.ok(within(riskRows[0]).getByText('-₹900.00'))
    assert.ok(within(riskRows[0]).getByText('1 bets'))
    assert.equal(screen.getAllByText('selections').length, 2)

    assert.deepEqual(
      apollo.subscriptions.map((call) => [
        call.query === WORLI_INSTANCE_UPDATED ? 'updated' : call.query === WORLI_BET_CREATED ? 'bet' : 'other',
        call.variables,
      ]),
      [
        ['updated', { id: ID }],
        ['bet', { instanceId: ID }],
      ],
    )
  })

  test('a denied caller sees the denial; nothing is queried or subscribed', () => {
    rbac.denied = new Set(['matka.worli:view', 'matka.worli:update'])
    renderPage(BASE_MOCKS())
    assert.equal(screen.getByRole('alert').textContent, 'Access denied')
    assert.equal(apollo.queries.length, 0)
    assert.equal(apollo.subscriptions.length, 0)
  })

  test('a viewer without update sees the page, and the controls card says access is denied', async () => {
    rbac.denied = new Set(['matka.worli:update'])
    renderPage(BASE_MOCKS())
    await ready()
    const controls = screen.getByRole('heading', { level: 2, name: 'Operator controls' }).closest('section') as HTMLElement
    assert.equal(within(controls).getByRole('alert').textContent, 'Access denied')
    assertAbsent(within(controls).queryByRole('button', { name: 'Pause' }))
  })

  test('a bad id goes back to the list at once, without a lookup or subscriptions', async () => {
    renderPage(BASE_MOCKS(), 'running')
    await screen.findByText('Worli list route')
    assert.equal(server.lookups, 0)
    assert.equal(apollo.subscriptions.length, 0)
    assert.equal(optionsFor(WORLI_INSTANCE)?.skip, true)
  })

  test('a missing session says so, then returns to the list after two seconds', async () => {
    renderPage([{ request: { query: WORLI_INSTANCE, variables: { id: ID } }, result: { data: { worliInstance: null } } }])
    await screen.findByText('Market not found')
    assert.equal(noticeTone('Market not found'), 'warn')
    assert.ok(screen.getByRole('heading', { level: 1, name: 'Market Details' }))
    assert.ok(screen.getByText('Returning to Worli Running Markets…'))
    assert.equal(apollo.subscriptions.length, 0, 'no live feed for a session that is not there')
    await screen.findByText('Worli list route', undefined, { timeout: 4000 })
  })

  test('a failed lookup says why, then returns to the list', async () => {
    renderPage([{ request: { query: WORLI_INSTANCE, variables: { id: ID } }, error: new Error('Network down') }])
    await screen.findByText('Failed to load market details: Network down')
    assert.equal(noticeTone('Failed to load market details: Network down'), 'error')
    await screen.findByText('Worli list route', undefined, { timeout: 4000 })
  })

  test('an unknown session is reported once: neither live feed starts unless the lookup finds the session', async () => {
    // The lookup and both feeds each failed with "Market session not found", so three identical toasts went up at once.
    renderPage([{ request: { query: WORLI_INSTANCE, variables: { id: ID } }, result: { errors: [{ message: 'Market session not found' }] } }])
    assert.equal(apollo.subscriptions.length, 0, 'no feed while the lookup is in flight')
    await screen.findByText('Market not found')
    assert.equal(apollo.subscriptions.length, 0, 'no feed after the lookup failed')
    await screen.findByText('Worli list route', undefined, { timeout: 4000 })
    assert.equal(apollo.subscriptions.length, 0)
  })

  test("the server's not-found answer shows the calm not-found notice, not a failed load", async () => {
    // admin-backend answers an id with no session in this whitelabel with the error "Market session not found",
    // which read "Failed to load market details: Market session not found" in the error tone.
    renderPage([{ request: { query: WORLI_INSTANCE, variables: { id: ID } }, result: { errors: [{ message: 'Market session not found' }] } }])
    await screen.findByText('Market not found')
    assert.equal(noticeTone('Market not found'), 'warn')
    assert.ok(screen.queryByText(/Failed to load market details/) === null, 'no failed-load notice')
    assert.ok(screen.getByRole('heading', { level: 1, name: 'Market Details' }))
    assert.ok(screen.getByText('Returning to Worli Running Markets…'))
    await screen.findByText('Worli list route', undefined, { timeout: 4000 })
  })

  test('a found session opens both live feeds unsilenced, so a feed that fails later is still shown', async () => {
    renderPage(BASE_MOCKS())
    assert.equal(apollo.subscriptions.length, 0, 'no feed while the lookup is in flight')
    await ready()
    assert.deepEqual(
      apollo.subscriptions.map((call) => (call.query === WORLI_INSTANCE_UPDATED ? 'updated' : call.query === WORLI_BET_CREATED ? 'bet' : 'other')),
      ['updated', 'bet'],
    )
    // No skipNotification context: the error link still toasts a real failure of either feed.
    assert.ok(apollo.subscriptions.every((call) => call.context === undefined && !call.closed))
  })

  test('a Super Admin in core mode is asked to select a whitelabel: no lookup, feed or control is started', async () => {
    // The server refuses Worli sessions in core mode ("Select a whitelabel to view and manage Worli sessions"): the
    // page showed that as a failed load, with a toast, and went back to the list.
    const auth = useAuthStore.getState(), ui = useUIStore.getState()
    useAuthStore.setState({ roles: ['Super Admin'] }); useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
    try {
      const core = renderPage(BASE_MOCKS())
      assert.ok(await screen.findByText('Select a whitelabel'))
      assert.ok(screen.getByRole('heading', { level: 1, name: 'Market Details' }))
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
      assert.equal(apollo.queries.length, 0, 'no WorliInstance lookup')
      assert.equal(server.lookups, 0)
      assert.equal(apollo.subscriptions.length, 0, 'no live feed')
      assertAbsent(screen.queryByRole('heading', { level: 2, name: 'Operator controls' }), 'the operator controls')
      assertAbsent(screen.queryByText(/Failed to load market details/), 'a failed-load notice')
      assertAbsent(screen.queryByText('Worli list route'), 'the list route')
      core.unmount()
      // With a site selected the same admin gets the session, as a whitelabel admin always does.
      useUIStore.setState({ directorMode: 'whitelabel', selectedWhitelabelId: 'grandwinn-com' })
      renderPage(BASE_MOCKS())
      await ready()
      assert.ok(screen.queryByText('Select a whitelabel') === null, 'no select state with a site selected')
      assert.ok(screen.getByRole('button', { name: 'Pause' }))
    } finally {
      useAuthStore.setState({ roles: auth.roles }); useUIStore.setState({ directorMode: ui.directorMode, selectedWhitelabelId: ui.selectedWhitelabelId })
    }
  })

  test('an instance update refetches; Auto-refresh turns the poll off; Refresh asks again', async () => {
    renderPage(BASE_MOCKS())
    await ready()
    const before = server.lookups
    await act(async () => {
      apollo.subscriptions[0].observer?.next({ data: { worliInstanceUpdated: { id: ID } } })
    })
    await waitFor(() => assert.ok(server.lookups > before))

    // Auto-refresh and Refresh live in the toolbar's "…" menu.
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Auto-refresh' }))
    assert.equal(optionsFor(WORLI_INSTANCE)?.pollInterval, 0)

    const again = server.lookups
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    const refresh = await screen.findByRole('menuitem', { name: 'Refresh' })
    await act(async () => {
      fireEvent.click(refresh)
    })
    await waitFor(() => assert.ok(server.lookups > again))
  })

  test('new bets fill the live feed, newest first, ten at most, with one replacing toast', async () => {
    renderPage(BASE_MOCKS())
    await ready()
    assertAbsent(screen.queryByRole('heading', { name: 'Live bets feed' }))
    const betSub = apollo.subscriptions.find((call) => call.query === WORLI_BET_CREATED)

    act(() => {
      for (let index = 0; index < 11; index += 1) {
        betSub?.observer?.next({ data: { worliBetCreated: bet({ id: `live-${index}`, betNumbers: `N${index}` }) } })
      }
      betSub?.observer?.next({ data: { worliBetCreated: null } })
    })

    assert.ok(screen.getByRole('heading', { level: 2, name: 'Live bets feed' }))
    assert.ok(screen.getByText('10 recent'))
    const rows = within(screen.getByRole('region', { name: 'Live bets' })).getAllByRole('listitem')
    assert.equal(rows.length, 10)
    assert.ok(within(rows[0]).getByText('N10'))
    assert.ok(within(rows[0]).getByText('HH:mm:ss@2026-10-07T05:00:00.000Z'))
    assert.equal(feedback.toasts.length, 11)
    assert.deepEqual(feedback.toasts[0], { message: 'New bet placed!', tone: 'ok', duration: 2000 })
    assert.equal(feedback.dismissed.length, 10)
  })

  test('the operator message shows until it is closed', async () => {
    renderPage([instanceMock({ operatorMessage: 'Results at 6 PM' }), bookMock])
    await ready()
    assert.ok(screen.getByText('Operator Message'))
    assert.ok(screen.getByText('Results at 6 PM'))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    assertAbsent(screen.queryByText('Results at 6 PM'))
  })

  test('Pause asks for a reason, sends it and reloads the session', async () => {
    renderPage([...BASE_MOCKS(), mutationMock(PAUSE_WORLI, 'pauseWorliInstance', { id: ID, reason: 'Exposure' })])
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Confirm PAUSE' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
    assert.ok(dialog.getByText('Please input a reason'))
    assert.equal(server.sent.length, 0)

    fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), { target: { value: 'Exposure' } })
    const before = server.lookups
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
    })
    await waitFor(() => assert.deepEqual(server.sent, [{ field: 'pauseWorliInstance', id: ID, reason: 'Exposure' }]))
    await waitFor(() => assertAbsent(screen.queryByRole('dialog')))
    await waitFor(() => assert.ok(server.lookups > before))

    // The prompt starts empty again.
    fireEvent.click(screen.getByRole('button', { name: 'Lock Now' }))
    const lock = within(screen.getByRole('dialog', { name: 'Confirm LOCK' }))
    assert.equal((lock.getByRole('textbox', { name: /Reason/ }) as HTMLTextAreaElement).value, '')
  })

  test('a failed Resume keeps its prompt open with the error', async () => {
    renderPage([
      instanceMock({ status: 'PAUSED' }), bookMock, betsMock(), activityMock,
      { request: { query: RESUME_WORLI, variables: { id: ID, reason: 'Back' } }, error: new Error('Not allowed now') },
    ])
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Confirm RESUME' }))
    fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), { target: { value: 'Back' } })
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
    })
    await screen.findByText('Not allowed now')
    assert.ok(screen.getByRole('dialog', { name: 'Confirm RESUME' }))
  })

  test('a failed Set Message keeps its dialog open with the error and the note', async () => {
    renderPage([
      ...BASE_MOCKS(),
      { request: { query: SET_MESSAGE_WORLI, variables: { id: ID, message: 'Closing early' } }, error: new Error('Message rejected') },
    ])
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Set Message' }))
    const message = within(screen.getByRole('dialog', { name: 'Set market message' }))
    fireEvent.change(message.getByRole('textbox', { name: 'Market message' }), { target: { value: 'Closing early' } })
    await act(async () => {
      fireEvent.click(message.getByRole('button', { name: 'OK' }))
    })
    await waitFor(() => assert.equal(message.getByRole('alert').textContent, 'Message rejected'))
    assert.ok(screen.getByRole('dialog', { name: 'Set market message' }))
    assert.equal((message.getByRole('textbox', { name: 'Market message' }) as HTMLInputElement).value, 'Closing early')
  })

  test('Set Message sends the note as typed; Adjust Suspend Minutes parses the minutes, then asks for a reason', async () => {
    renderPage([
      ...BASE_MOCKS(),
      mutationMock(SET_MESSAGE_WORLI, 'setWorliMarketMessage', { id: ID, message: 'Closing early' }),
      mutationMock(ADJUST_SUSPEND_WORLI, 'adjustWorliSuspendMinutes', { id: ID, minutes: 12, reason: 'Late start' }),
    ])
    await ready()

    fireEvent.click(screen.getByRole('button', { name: 'Set Message' }))
    const message = within(screen.getByRole('dialog', { name: 'Set market message' }))
    fireEvent.change(message.getByRole('textbox', { name: 'Market message' }), { target: { value: 'Closing early' } })
    await act(async () => {
      fireEvent.click(message.getByRole('button', { name: 'OK' }))
    })
    await waitFor(() => assertAbsent(screen.queryByRole('dialog')))

    fireEvent.click(screen.getByRole('button', { name: 'Adjust Suspend Minutes' }))
    const minutes = within(screen.getByRole('dialog', { name: 'Adjust suspend minutes' }))
    const field = minutes.getByRole('textbox', { name: 'Minutes before close' }) as HTMLInputElement
    assert.equal(field.value, '5')
    fireEvent.change(field, { target: { value: '12abc' } })
    fireEvent.click(minutes.getByRole('button', { name: 'OK' }))

    const reason = within(screen.getByRole('dialog', { name: 'Reason for suspend adjustment' }))
    // The minutes dialog's OK is gone once this prompt opens, so it hands focus back to the flow's trigger.
    assert.ok(
      dialogs.restoreFocusTo.get('Reason for suspend adjustment')?.current ===
        screen.getByRole('button', { name: 'Adjust Suspend Minutes' }),
      'the suspend reason prompt restores focus to Adjust Suspend Minutes',
    )
    fireEvent.change(reason.getByRole('textbox', { name: /Reason/ }), { target: { value: 'Late start' } })
    await act(async () => {
      fireEvent.click(reason.getByRole('button', { name: 'Confirm' }))
    })
    await waitFor(() => assert.deepEqual(server.sent, [
      { field: 'setWorliMarketMessage', id: ID, message: 'Closing early' },
      { field: 'adjustWorliSuspendMinutes', id: ID, minutes: 12, reason: 'Late start' },
    ]))
    await waitFor(() => assertAbsent(screen.queryByRole('dialog')))

    // The note was cleared after a successful send.
    fireEvent.click(screen.getByRole('button', { name: 'Set Message' }))
    assert.equal((screen.getByRole('textbox', { name: 'Market message' }) as HTMLInputElement).value, '')
  })

  test('the book tab filters and sorts the selections and keeps its filters across tab switches', async () => {
    renderPage(BASE_MOCKS())
    await ready()
    fireEvent.click(screen.getByRole('tab', { name: 'Book analysis' }))
    await screen.findByText('Total book stake')
    assert.ok(screen.getByText('₹5000.00'))
    const single = () => screen.getByRole('region', { name: 'SINGLE selections' })
    assert.ok(screen.getByText('(3 selections)'))
    assert.deepEqual(
      within(single()).getAllByRole('listitem').map((item) => item.firstElementChild?.textContent),
      ['1', '2', '12'],
    )
    assert.ok(within(single()).getByText('99+'))

    fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'pl:asc' } })
    assert.deepEqual(
      within(single()).getAllByRole('listitem').map((item) => item.firstElementChild?.textContent),
      ['12', '1', '2'],
    )
    fireEvent.change(screen.getByLabelText('Bid type'), { target: { value: 'JODI' } })
    assertAbsent(screen.queryByRole('region', { name: 'SINGLE selections' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search selection' }), { target: { value: '6' } })
    const jodi = within(screen.getByRole('region', { name: 'JODI selections' }))
    assert.equal(jodi.getAllByRole('listitem').length, 1)
    assert.ok(jodi.getByText('-₹600.00'))

    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }))
    assertAbsent(screen.queryByRole('searchbox', { name: 'Search selection' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Book analysis' }))
    assert.equal((screen.getByRole('searchbox', { name: 'Search selection' }) as HTMLInputElement).value, '6')
  })

  test('the bets tab lists, searches, filters by bid type, exports and voids', async () => {
    renderPage([
      ...BASE_MOCKS(),
      betsMock({ bidType: 'JODI' }, [BETS[1]]),
      mutationMock(VOID_BET, 'voidMatkaBet', { id: 'bet-1', reason: 'Duplicate' }),
    ])
    await ready()
    fireEvent.click(screen.getByRole('tab', { name: 'Bets' }))
    await screen.findByText('user-abc...')
    assert.deepEqual(optionsFor(WORLI_BETS), {
      variables: { instanceId: ID, filters: { bidType: undefined, search: undefined }, page: 1, limit: 20 },
      pollInterval: 5000,
    })

    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    assert.equal(rows.length, 2)
    const first = within(rows[0])
    for (const text of ['SP', '128', '₹100.00', '9.50x', '₹950.00', 'Active', 'HH:mm:ss@2026-10-07T05:00:00.000Z']) {
      assert.ok(first.getByText(text))
    }
    assert.equal((within(rows[1]).getByRole('button', { name: 'Void' }) as HTMLButtonElement).disabled, true)
    assert.ok(screen.getByText('1–2 of 2'))

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search bets' }), { target: { value: 'zzz' } })
    assert.equal(within(screen.getByRole('table')).getAllByRole('row').length, 2)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search bets' }), { target: { value: '' } })

    // Export CSV downloads every matching bet (it used to say "Export feature coming soon").
    const saved: Array<{ name: string; csv: Blob }> = []
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL, click: HTMLAnchorElement.prototype.click }
    let blob: Blob | null = null
    URL.createObjectURL = (value: Blob | MediaSource) => { blob = value as Blob; return 'blob:worli-bets' }
    URL.revokeObjectURL = () => {}
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) { if (blob) saved.push({ name: this.download, csv: blob }) }
    try {
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
      })
      await waitFor(() => assert.equal(saved.length, 1, 'one CSV file is saved'))
    } finally {
      Object.assign(URL, { createObjectURL: original.create, revokeObjectURL: original.revoke })
      HTMLAnchorElement.prototype.click = original.click
    }
    assert.equal(saved[0].name, 'worli-bets-3f2b8c1e.csv')
    // jsdom's Blob has no text(); FileReader reads it.
    const csv = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.readAsText(saved[0].csv)
    })
    const lines = csv.split('\n')
    assert.equal(lines.length, 3)
    assert.match(lines[0], /^"Bet ID","User ID","Bid Type","Selection","Stake"/)
    assert.match(lines[1], /^"bet-1","user-abcdefghijkl","SP","128","100","9.5","950","ACTIVE","INR"/)
    assert.ok(server.bets.some((value) => value.limit === 100 && value.page === 1), 'the export pages 100 bets at a time')
    assert.ok(!feedback.toasts.some((entry) => entry.message === 'Export feature coming soon'))

    // The search re-rendered the rows, so the first one is looked up again.
    const firstRow = within(screen.getByRole('table')).getAllByRole('row')[1]
    fireEvent.click(within(firstRow).getByRole('button', { name: 'Void' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Confirm VOID Bet' }))
    fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), { target: { value: 'Duplicate' } })
    const betsBefore = server.bets.length
    const lookupsBefore = server.lookups
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
    })
    await waitFor(() => assert.deepEqual(server.sent, [{ field: 'voidMatkaBet', id: 'bet-1', reason: 'Duplicate' }]))
    // The server's own answer, once.
    await waitFor(() => assert.deepEqual(feedback.toasts.at(-1), { message: 'Done', tone: 'ok', duration: 3000 }))
    await waitFor(() => assert.ok(server.bets.length > betsBefore && server.lookups > lookupsBefore))

    fireEvent.change(screen.getByLabelText('Filter by bid type'), { target: { value: 'JODI' } })
    await waitFor(() => assert.deepEqual(optionsFor(WORLI_BETS)?.variables, {
      instanceId: ID,
      filters: { bidType: 'JODI', search: undefined },
      page: 1,
      limit: 20,
    }))
    await waitFor(() => assert.equal(within(screen.getByRole('table')).getAllByRole('row').length, 2))
  })

  test('a failed Void keeps its reason prompt open with the error, without the success toast', async () => {
    renderPage([
      ...BASE_MOCKS(),
      { request: { query: VOID_BET, variables: { id: 'bet-1', reason: 'Duplicate' } }, error: new Error('Bet already settled') },
    ])
    await ready()
    fireEvent.click(screen.getByRole('tab', { name: 'Bets' }))
    await screen.findByText('user-abc...')
    const firstRow = within(screen.getByRole('table')).getAllByRole('row')[1]
    fireEvent.click(within(firstRow).getByRole('button', { name: 'Void' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Confirm VOID Bet' }))
    fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), { target: { value: 'Duplicate' } })
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
    })
    await waitFor(() => assert.equal(dialog.getByRole('alert').textContent, 'Bet already settled'))
    assert.ok(screen.getByRole('dialog', { name: 'Confirm VOID Bet' }))
    assert.equal((dialog.getByRole('textbox', { name: /Reason/ }) as HTMLTextAreaElement).value, 'Duplicate')
    assert.ok(!feedback.toasts.some((entry) => entry.message === 'Bet voided successfully'))
  })

  test('a Void the server refuses keeps its prompt open with the server reason, and only open bets can be voided', async () => {
    const settled = [
      bet({ status: 'active' }),
      bet({ id: 'bet-won', status: 'won' }),
      bet({ id: 'bet-lost', status: 'lost' }),
      bet({ id: 'bet-void', status: 'void' }),
    ]
    renderPage([
      instanceMock(), bookMock, betsMock(undefined, settled), activityMock,
      {
        request: { query: VOID_BET, variables: { id: 'bet-1', reason: 'Duplicate' } },
        result: { data: { voidMatkaBet: { success: false, message: 'Rollback the settled result before voiding this bet' } } },
      },
    ])
    await ready()
    fireEvent.click(screen.getByRole('tab', { name: 'Bets' }))
    await waitFor(() => assert.equal(within(screen.getByRole('table')).getAllByRole('row').length, 5))
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    // The API sends statuses lower-case: won, lost and void bets cannot be voided.
    assert.deepEqual(rows.map((row) => (within(row).getByRole('button', { name: 'Void' }) as HTMLButtonElement).disabled), [false, true, true, true])
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Void' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Confirm VOID Bet' }))
    fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), { target: { value: 'Duplicate' } })
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
    })
    await waitFor(() => assert.equal(dialog.getByRole('alert').textContent, 'Rollback the settled result before voiding this bet'))
    assert.ok(screen.getByRole('dialog', { name: 'Confirm VOID Bet' }))
    assert.ok(!feedback.toasts.some((entry) => entry.tone === 'ok'), 'no success toast for a refusal')
  })

  test('a locked session says betting is closed and offers only the controls that still apply', async () => {
    renderPage([instanceMock({ status: 'LOCKED' }), bookMock, betsMock(), activityMock])
    await ready()
    assert.equal(statNote('Total bets'), 'Closed · Betting closed')
    const enabled = (name: string) => !(screen.getByRole('button', { name }) as HTMLButtonElement).disabled
    assert.deepEqual(['Pause', 'Resume', 'Lock Now', 'Close Now', 'Set Message', 'Adjust Suspend Minutes'].map(enabled), [false, false, false, true, true, true])
    // Locked by the clock (or past the result or the close), the server says it cannot be unlocked: no button.
    assertAbsent(screen.queryByRole('button', { name: 'Unlock' }), 'Unlock')
  })

  test('G501: a session Lock Now stopped offers Unlock next to Lock Now / Close Now; it asks for a reason, sends it and reloads', async () => {
    renderPage([
      instanceMock({ status: 'LOCKED', canUnlock: true }), bookMock, betsMock(), activityMock,
      mutationMock(UNLOCK_WORLI, 'unlockWorliInstance', { id: ID, reason: 'Locked by mistake' }),
    ])
    await ready()
    const controls = screen.getByRole('button', { name: 'Close Now' }).parentElement as HTMLElement
    const names = within(controls).getAllByRole('button').map((button) => button.textContent)
    assert.deepEqual(names.slice(names.indexOf('Lock Now'), names.indexOf('Lock Now') + 3), ['Lock Now', 'Close Now', 'Unlock'])
    assert.equal((screen.getByRole('button', { name: 'Unlock' }) as HTMLButtonElement).disabled, false)

    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Confirm UNLOCK' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
    assert.ok(dialog.getByText('Please input a reason'))
    assert.equal(server.sent.length, 0)
    fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), { target: { value: 'Locked by mistake' } })
    const before = server.lookups
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
    })
    await waitFor(() => assert.deepEqual(server.sent, [{ field: 'unlockWorliInstance', id: ID, reason: 'Locked by mistake' }]))
    await waitFor(() => assertAbsent(screen.queryByRole('dialog')))
    await waitFor(() => assert.ok(server.lookups > before))
  })

  test('G501: Unlock stays behind matka.worli update with the other controls', async () => {
    rbac.denied = new Set(['matka.worli:update'])
    renderPage([instanceMock({ status: 'LOCKED', canUnlock: true }), bookMock, betsMock(), activityMock])
    await ready()
    const controls = screen.getByRole('heading', { level: 2, name: 'Operator controls' }).closest('section') as HTMLElement
    assert.equal(within(controls).getByRole('alert').textContent, 'Access denied')
    assertAbsent(screen.queryByRole('button', { name: 'Unlock' }), 'Unlock')
  })

  test('the activity log lists entries newest first with their reason and actor', async () => {
    renderPage(BASE_MOCKS())
    await ready()
    fireEvent.click(screen.getByRole('tab', { name: 'Activity log' }))
    await screen.findByText('Exposure too high')
    assert.deepEqual(optionsFor(WORLI_ACTIVITY), { variables: { instanceId: ID }, pollInterval: 10000 })
    const entries = within(screen.getByRole('heading', { level: 2, name: 'Activity log' }).closest('section') as HTMLElement)
      .getAllByRole('listitem')
    assert.equal(entries.length, 2)
    assert.ok(within(entries[0]).getByText('Lock'))
    assert.ok(within(entries[0]).getByText('dd MMM yyyy, HH:mm:ss#2026-10-07T05:10:00.000Z'))
    assert.ok(within(entries[0]).getByText('admin-7'))
    assert.ok(within(entries[0]).getByText('2'))
    assert.ok(within(entries[1]).getByText('Message'))
    assert.ok(entries[0].querySelector('blockquote') !== null)
    assert.ok(entries[1].querySelector('blockquote') === null)
  })

  test('an empty book, bets list and activity log say so', async () => {
    renderPage([
      instanceMock(),
      { request: { query: WORLI_BOOK, variables: { instanceId: ID, side: 'OPEN' } }, maxUsageCount: Number.POSITIVE_INFINITY, result: { data: { worliBook: null } } },
      betsMock(undefined, []),
      { request: { query: WORLI_ACTIVITY, variables: { instanceId: ID } }, maxUsageCount: Number.POSITIVE_INFINITY, result: { data: { worliActivity: [] } } },
    ])
    await ready()
    await screen.findByText('No risk data available')
    assertAbsent(screen.queryByRole('heading', { name: 'Bid type distribution' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Book analysis' }))
    await screen.findByText('No book data available')
    fireEvent.click(screen.getByRole('tab', { name: 'Bets' }))
    await screen.findByText('No data')
    fireEvent.click(screen.getByRole('tab', { name: 'Activity log' }))
    await screen.findByText('No activity recorded yet')
  })
})
