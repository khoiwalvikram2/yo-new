import { beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { print } from 'graphql'
import { ADMIN_WITHDRAWAL_REQUEST_STATS, ADMIN_WITHDRAWAL_REQUESTS } from '@/lib/graphql/withdrawals'
import { ADMIN_PAYMENT_PLAYER_CONTEXT } from '@/lib/graphql/paymentPlayerContext'
import WithdrawalRequestsPage from './WithdrawalRequests'
import type { WithdrawalRequest } from './withdrawalRequestsModel'

/* The Withdrawals Split queue (owner's pick of 2026-12-17) against mocked Apollo hooks: the backend fields of Task B
   (pendingAmount, today, reviewerName, adminPaymentPlayerContext) are answered here. */

type Input = Record<string, unknown>
type Options = { variables?: { input?: Input; id?: string; userId?: string }; skip?: boolean }

const hooks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  refetch: vi.fn(),
  setStatus: vi.fn(),
  sendPayout: vi.fn(),
  toast: vi.fn(),
  perms: new Set<string>(),
}))

vi.mock('@apollo/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apollo/client')>()),
  useQuery: hooks.useQuery,
  useMutation: hooks.useMutation,
}))
vi.mock('./usePaymentWhitelabelScope', () => ({
  usePaymentWhitelabelScope: () => ({ key: 'admin-1:site-a', superAdmin: false, selectionRequired: false, expectedTenant: null, readOnly: false, isCurrent: () => true }),
}))
vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    formatAmount: (amount: number, currency = 'INR') => `${currency} ${amount.toFixed(2)}`,
    convertFromWhitelabelCurrency: (amount: number) => amount,
    getCurrencySymbol: () => '₹',
  }),
}))
vi.mock('@/shared/core/useFormatDate', () => ({ useFormatDate: () => ({ formatDateTime: (value: string) => `at:${value.slice(0, 10)}` }) }))
vi.mock('@/ui/components/toast', () => ({ toast: hooks.toast }))
vi.mock('./components/useRequestsExport', () => ({ useWithdrawalRequestsExport: () => ({ exporting: false, disabled: false, run: vi.fn() }) }))
vi.mock('@/shared/core/RBACGuard', () => ({
  RBACGuard: ({ required, children, fallback }: { required: { domain: string; actions: string[] }[]; children: ReactNode; fallback?: ReactNode }) =>
    required.every((req) => req.actions.some((action) => hooks.perms.has(`${req.domain}:${action}`))) ? <>{children}</> : <>{fallback ?? 'Access denied'}</>,
}))

const name = (document: unknown) => (document as { definitions: { name?: { value: string } }[] }).definitions[0].name?.value

function request(id: string, overrides: Partial<WithdrawalRequest> = {}): WithdrawalRequest {
  return {
    id, userId: `u-${id}`, amount: 1250, currency: 'INR', status: 'PENDING', reviewerId: null, reviewerName: null, reviewedAt: null, note: null,
    createdAt: '2026-12-17T08:30:00.000Z', updatedAt: '2026-12-17T08:30:00.000Z', gatewayPayout: null,
    account: { id: `a-${id}`, method: 'UPI', accountNumber: `${id}@okbank`, accountHolderName: `Holder ${id}` },
    user: { id: `u-${id}`, name: `Player ${id}`, email: null, phone: '+91 90000 00001' },
    ...overrides,
  }
}

let list: WithdrawalRequest[]
let total: number
let afterRefetch: WithdrawalRequest[] | null
let linked: WithdrawalRequest[] | null
let gateway: { tenant: string; payoutEnabled: boolean }
let context: unknown
let contextError: Error | undefined
let listInputs: Input[]

beforeEach(() => {
  list = [request('wd-1'), request('wd-2'), request('wd-3')]
  total = 3
  afterRefetch = null
  linked = null
  gateway = { tenant: 'site-a', payoutEnabled: false }
  context = { userId: 'u-wd-1', balance: 450, deposited30d: 5000, withdrawn30d: 2900, openBets: 2, joinedAt: '2026-05-01T00:00:00.000Z' }
  contextError = undefined
  listInputs = []
  hooks.perms = new Set(['payments.withdrawals:view', 'payments.withdrawals:approve', 'payments.withdrawals:reject'])
  for (const mock of [hooks.useQuery, hooks.useMutation, hooks.refetch, hooks.setStatus, hooks.sendPayout, hooks.toast]) mock.mockReset()
  hooks.refetch.mockImplementation(async () => {
    if (afterRefetch) { list = afterRefetch; total = afterRefetch.length }
    return { data: { adminWithdrawalRequests: { items: list, total } } }
  })
  hooks.useQuery.mockImplementation((document: unknown, options: Options = {}) => {
    if (options.skip) return { data: undefined, loading: false }
    const input = options.variables?.input ?? {}
    switch (name(document)) {
      case 'AdminWithdrawalRequestStats':
        return { data: { adminWithdrawalRequestStats: { pending: 3, pendingAmount: 51500, today: { done: 23, doneAmount: 112300, failed: 1 } } }, loading: false, refetch: async () => ({}) }
      case 'WithdrawalGatewayConfig':
        return { data: { withdrawalGatewayConfig: gateway }, loading: false }
      case 'AdminWithdrawalHistory':
        return { data: { adminWithdrawalHistory: [] }, loading: false }
      case 'AdminPaymentPlayerContext':
        return { data: contextError ? undefined : { adminPaymentPlayerContext: context }, error: contextError, loading: false }
      default:
        if ('id' in input) return { data: { adminWithdrawalRequests: { items: linked ?? [], total: 1 } }, loading: false }
        if (input.limit === 1) return { data: { adminWithdrawalRequests: { items: [list[list.length - 1]], total: 1 } }, loading: false }
        listInputs.push(input)
        return { data: { adminWithdrawalRequests: { items: list, total } }, loading: false, refetch: hooks.refetch }
    }
  })
  hooks.useMutation.mockImplementation((document: unknown) => {
    if (name(document) === 'SendWelivepayPayout') return [hooks.sendPayout, { loading: false }]
    if (name(document) === 'SetWithdrawalStatus') return [hooks.setStatus, { loading: false }]
    return [vi.fn(), { loading: false }]
  })
  hooks.setStatus.mockResolvedValue({ data: { setWithdrawalStatus: { success: true, message: 'ok', request: null } } })
})

function renderPage(entry = '/payments/withdrawals') {
  return render(<MemoryRouter initialEntries={[entry]}><WithdrawalRequestsPage /></MemoryRouter>)
}

const card = () => screen.getByRole('region', { name: 'Request' })
const row = (id: string) => screen.getByRole('button', { name: new RegExp(`^Player ${id}(?!\\d)`) })
const button = (label: string) => within(card()).getByRole('button', { name: label })

describe('WithdrawalRequestsPage contract', () => {
  test('asks for the new fields by their contract names and pages the list by 20', () => {
    renderPage()
    assert.match(print(ADMIN_WITHDRAWAL_REQUESTS), /reviewerName/)
    assert.match(print(ADMIN_WITHDRAWAL_REQUEST_STATS), /pendingAmount\s+today\s*\{\s*done\s+doneAmount\s+failed\s*\}/)
    assert.match(print(ADMIN_PAYMENT_PLAYER_CONTEXT), /adminPaymentPlayerContext\(userId: \$userId\)\s*\{\s*userId\s+balance\s+deposited30d\s+withdrawn30d\s+openBets\s+joinedAt/)
    assert.deepEqual(listInputs.at(-1), { status: 'PENDING', query: undefined, fromDate: undefined, toDate: undefined, offset: 0, limit: 20 })
  })

  test('the strip reads the API: waiting and its amount, the oldest, paid and failed today; no mockup tags', () => {
    renderPage()
    const strip = screen.getByRole('region', { name: 'Withdrawals today' })
    assert.match(strip.textContent ?? '', /Waiting3INR 51500\.00 to pay/)
    assert.match(strip.textContent ?? '', /Player wd-3 · INR 1250\.00/)
    assert.match(strip.textContent ?? '', /Paid today23INR 112300\.00/)
    assert.match(strip.textContent ?? '', /Failed today1Payouts that did not go through/)
    assert.equal(screen.queryByText(/New API/), null)
  })
})

describe('WithdrawalRequestsPage split', () => {
  test('opens the first request with its pay-to slip, the player and the player context', () => {
    renderPage()
    assert.equal(row('wd-1').getAttribute('aria-current'), 'true')
    within(card()).getByText('Withdrawal · #wd-1')
    within(card()).getByText('wd-1@okbank')
    within(card()).getByText('Balance')
    within(card()).getByText('Player since at:2026-05-01')
    fireEvent.click(row('wd-2'))
    within(card()).getByText('Withdrawal · #wd-2')
  })

  test('the player context leaves its tiles out when it fails', () => {
    contextError = new Error('down')
    renderPage()
    within(card()).getByText('Player wd-1')
    assert.equal(within(card()).queryByText('Balance'), null)
  })

  test('Mark as paid confirms in place, sends COMPLETED with the note, then the next request opens', async () => {
    afterRefetch = [request('wd-2'), request('wd-3')]
    renderPage()
    fireEvent.click(button('Mark as paid'))
    within(card()).getByText('Mark INR 1250.00 as paid to Player wd-1?')
    fireEvent.change(within(card()).getByRole('textbox', { name: 'Note (optional), e.g. IMPS ref' }), { target: { value: ' IMPS 42 ' } })
    fireEvent.click(button('Yes, paid'))
    await waitFor(() => assert.equal(hooks.setStatus.mock.calls.length, 1))
    assert.deepEqual(hooks.setStatus.mock.calls[0][0], { variables: { input: { id: 'wd-1', status: 'COMPLETED', note: 'IMPS 42' } } })
    await waitFor(() => within(card()).getByText('Withdrawal · #wd-2'))
    assert.deepEqual(hooks.toast.mock.calls.at(-1)?.[0], { message: 'Marked paid · INR 1250.00 · Player wd-1 · next one open', tone: 'ok' })
  })

  test('Reject maps Payout failed to FAILED and Cancel request to CANCELLED, with the chosen reason', async () => {
    renderPage()
    fireEvent.click(button('Reject'))
    fireEvent.click(within(card()).getByRole('button', { name: 'Name does not match' }))
    fireEvent.click(within(card()).getAllByRole('button', { name: 'Reject' }).at(-1) as HTMLElement)
    await waitFor(() => assert.equal(hooks.setStatus.mock.calls.length, 1))
    assert.deepEqual(hooks.setStatus.mock.calls[0][0].variables.input, { id: 'wd-1', status: 'FAILED', note: 'Name does not match' })

    fireEvent.click(button('Reject'))
    fireEvent.click(within(card()).getByRole('button', { name: 'Cancel request' }))
    fireEvent.click(within(card()).getAllByRole('button', { name: 'Reject' }).at(-1) as HTMLElement)
    await waitFor(() => assert.equal(hooks.setStatus.mock.calls.length, 2))
    assert.equal(hooks.setStatus.mock.calls[1][0].variables.input.status, 'CANCELLED')
  })

  test('the last pending request handled: the queue reads All clear and nothing is selected', async () => {
    list = [request('wd-1')]
    total = 1
    afterRefetch = []
    const view = renderPage()
    fireEvent.click(button('Mark as paid'))
    fireEvent.click(button('Yes, paid'))
    await waitFor(() => assert.equal(hooks.refetch.mock.calls.length > 0, true))
    view.rerender(<MemoryRouter><WithdrawalRequestsPage /></MemoryRouter>)
    await waitFor(() => screen.getByText('All clear'))
    assert.equal(screen.queryByRole('region', { name: 'Request' }), null)
  })

  test('a request another reviewer settled shows as it stands, without the action bar', async () => {
    hooks.setStatus.mockResolvedValue({ data: { setWithdrawalStatus: { success: false, message: 'Already completed', request: { ...request('wd-1'), status: 'COMPLETED', reviewerName: 'Priya' } } } })
    renderPage()
    fireEvent.click(button('Mark as paid'))
    fireEvent.click(button('Yes, paid'))
    await waitFor(() => within(card()).getByText('Completed'))
    assert.equal(within(card()).queryByRole('button', { name: 'Mark as paid' }), null)
  })

  test('a role that may only look gets one line instead of the bar', () => {
    hooks.perms = new Set(['payments.withdrawals:view'])
    renderPage()
    within(card()).getByText('You can see requests here, not pay them.')
    assert.equal(within(card()).queryByRole('button', { name: 'Reject' }), null)
  })

  test('a deep link to a settled request opens it on its own tab', async () => {
    linked = [request('wd-9', { status: 'COMPLETED', reviewedAt: '2026-12-17T10:00:00.000Z', reviewerName: 'Priya' })]
    renderPage('/payments/withdrawals?withdrawalId=wd-9')
    await waitFor(() => within(card()).getByText('Withdrawal · #wd-9'))
    assert.equal(screen.getByRole('tab', { name: /Completed/ }).getAttribute('aria-selected'), 'true')
    within(card()).getByText('Asked at:2026-12-17 · completed at:2026-12-17 by Priya')
  })

  test('with WeLivePay payouts on, a pending bank request is paid through WeLivePay, never marked paid by hand', () => {
    gateway = { tenant: 'site-a', payoutEnabled: true }
    list = [request('wd-1', { account: { id: 'a', method: 'BANK', accountNumber: '50100481223907', ifscCode: 'HDFC0001234', bankName: 'HDFC Bank', accountHolderName: 'Neha' } })]
    renderPage()
    button('Pay INR 1250.00 via WeLivePay')
    assert.equal(within(card()).queryByRole('button', { name: 'Mark as paid' }), null)
    within(card()).getByText('5010 0481 2239 07')
  })
})

describe('WithdrawalRequestsPage paging', () => {
  test('the sticky pager reads the range; a new page asks the next 20 and opens its first row', () => {
    total = 86
    renderPage()
    screen.getByText('1–20 of 86')
    assert.equal((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled, true)
    screen.getByRole('button', { name: 'Next 20 ›' })
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    assert.equal(listInputs.at(-1)?.offset, 20)
    assert.equal(row('wd-1').getAttribute('aria-current'), 'true')
  })

  test('a page emptied by the last action steps back one page', async () => {
    total = 21
    const view = renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    assert.equal(listInputs.at(-1)?.offset, 20)
    list = []
    view.rerender(<MemoryRouter><WithdrawalRequestsPage /></MemoryRouter>)
    await waitFor(() => assert.equal(listInputs.at(-1)?.offset, 0))
  })
})
