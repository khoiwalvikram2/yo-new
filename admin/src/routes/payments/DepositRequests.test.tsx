import { beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { print } from 'graphql'
import { ADMIN_DEPOSIT_REQUEST_STATS, ADMIN_DEPOSIT_REQUESTS } from '@/lib/graphql/deposits'
import DepositRequestsPage from './DepositRequests'
import type { DepositRequest } from './depositRequestsModel'

/* The Deposits Split queue (owner's pick of 2026-12-17) against mocked Apollo hooks: utrMatches, reviewerName and the
   stats' pendingAmount and today (backend Task B) are answered here. */

type Input = Record<string, unknown>
type Options = { variables?: { input?: Input }; skip?: boolean; onData?: (payload: unknown) => void }

const hooks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useSubscription: vi.fn(),
  refetch: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
  toast: vi.fn(),
  perms: new Set<string>(),
}))

vi.mock('@apollo/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apollo/client')>()),
  useQuery: hooks.useQuery,
  useMutation: hooks.useMutation,
  useSubscription: hooks.useSubscription,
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
vi.mock('./components/useRequestsExport', () => ({ useDepositRequestsExport: () => ({ exporting: false, disabled: false, run: vi.fn() }) }))
vi.mock('./components/DepositRequestsProof', () => ({
  DepositRequestsProofPreview: ({ requestId }: { requestId: string }) => <img alt={`Proof of ${requestId}`} />,
}))
vi.mock('@/shared/core/RBACGuard', () => ({
  RBACGuard: ({ required, children, fallback }: { required: { domain: string; actions: string[] }[]; children: ReactNode; fallback?: ReactNode }) =>
    required.every((req) => req.actions.some((action) => hooks.perms.has(`${req.domain}:${action}`))) ? <>{children}</> : <>{fallback ?? 'Access denied'}</>,
}))

const name = (document: unknown) => (document as { definitions: { name?: { value: string } }[] }).definitions[0].name?.value

function deposit(id: string, overrides: Partial<DepositRequest> = {}): DepositRequest {
  return {
    id, userId: `u-${id}`, amount: 8400, currency: 'INR', method: 'UPI', utr: `2182414704${id.slice(-2)}`, referenceId: 'dash:p1797', proofKey: 'inline',
    hasProof: true, status: 'PENDING', reviewerId: null, reviewerName: null, reviewedAt: null, note: null, utrMatches: [], walletTxnId: null,
    createdAt: '2026-12-17T04:05:00.000Z', updatedAt: '2026-12-17T04:05:00.000Z',
    user: { id: `u-${id}`, name: `Player ${id}`, email: null, phone: '+91 90000 10791' }, gateway: null,
    ...overrides,
  }
}

let list: DepositRequest[]
let afterRefetch: DepositRequest[] | null
let listInputs: Input[]
let subscription: Options | undefined

beforeEach(() => {
  list = [deposit('d-11'), deposit('d-12', { utrMatches: [{ id: 'd-07', status: 'APPROVED', createdAt: '2026-12-10T10:00:00.000Z' }] })]
  afterRefetch = null
  listInputs = []
  subscription = undefined
  hooks.perms = new Set(['payments.deposits:view', 'payments.deposits:approve', 'payments.deposits:reject'])
  for (const mock of [hooks.useQuery, hooks.useMutation, hooks.useSubscription, hooks.refetch, hooks.approve, hooks.reject, hooks.toast]) mock.mockReset()
  hooks.refetch.mockImplementation(async () => {
    if (afterRefetch) list = afterRefetch
    return { data: { adminDepositRequests: { items: list, total: list.length } } }
  })
  hooks.useSubscription.mockImplementation((_document: unknown, options: Options) => { subscription = options })
  hooks.useQuery.mockImplementation((document: unknown, options: Options = {}) => {
    if (options.skip) return { data: undefined, loading: false }
    const input = options.variables?.input ?? {}
    if (name(document) === 'AdminDepositRequestStats') {
      return { data: { adminDepositRequestStats: { pending: 2, pendingAmount: 60600, today: { done: 41, doneAmount: 184500, failed: 2 } } }, loading: false, refetch: async () => ({}) }
    }
    if (name(document) === 'AdminPaymentPlayerContext') return { data: { adminPaymentPlayerContext: null }, loading: false }
    if ('id' in input || input.limit === 1) return { data: { adminDepositRequests: { items: list.slice(-1), total: 1 } }, loading: false }
    listInputs.push(input)
    return { data: { adminDepositRequests: { items: list, total: list.length } }, loading: false, refetch: hooks.refetch }
  })
  hooks.useMutation.mockImplementation((document: unknown) => [name(document) === 'ApproveDepositRequest' ? hooks.approve : hooks.reject, { loading: false }])
  hooks.approve.mockResolvedValue({ data: { approveDepositRequest: { success: true, message: 'ok' } } })
  hooks.reject.mockResolvedValue({ data: { rejectDepositRequest: { success: true, message: 'ok' } } })
})

const renderPage = () => render(<MemoryRouter initialEntries={['/payments/deposits']}><DepositRequestsPage /></MemoryRouter>)
const card = () => screen.getByRole('region', { name: 'Request' })
const row = (id: string) => screen.getByRole('button', { name: new RegExp(`^Player ${id}(?!\\d)`) })

describe('DepositRequestsPage', () => {
  test('asks for utrMatches, reviewerName and the strip figures; lists pay-ins too, 20 a page', () => {
    renderPage()
    assert.match(print(ADMIN_DEPOSIT_REQUESTS), /reviewerName[\s\S]*utrMatches\s*\{\s*id\s+status\s+createdAt\s*\}/)
    assert.match(print(ADMIN_DEPOSIT_REQUEST_STATS), /pendingAmount\s+today\s*\{\s*done\s+doneAmount\s+failed\s*\}/)
    assert.equal(listInputs.at(-1)?.includeGatewayOrders, true)
    assert.equal(listInputs.at(-1)?.limit, 20)
    assert.match(screen.getByRole('region', { name: 'Deposits today' }).textContent ?? '', /Waiting2INR 60600\.00 to credit/)
  })

  test('a UTR used on another deposit is flagged in the list and called out in the check', () => {
    renderPage()
    within(row('d-12')).getByText('UTR used before')
    assert.equal(within(row('d-11')).queryByText('UTR used before'), null)
    within(card()).getByText('UTR not used on another deposit')
    fireEvent.click(row('d-12'))
    within(card()).getByText(/on deposit #d-07 \(approved\)\./)
    within(card()).getByRole('img', { name: 'Proof of d-12' })
  })

  test('Approve needs a remark; a chip fills it; the next request opens after', async () => {
    renderPage()
    fireEvent.click(within(card()).getByRole('button', { name: 'Approve INR 8400.00' }))
    const go = within(card()).getByRole('button', { name: 'Approve and credit' }) as HTMLButtonElement
    assert.equal(go.disabled, true)
    fireEvent.click(within(card()).getByRole('button', { name: 'UTR matched' }))
    assert.equal(go.disabled, false)
    fireEvent.click(go)
    await waitFor(() => assert.equal(hooks.approve.mock.calls.length, 1))
    assert.deepEqual(hooks.approve.mock.calls[0][0], { variables: { input: { id: 'd-11', note: 'UTR matched' } } })
    await waitFor(() => within(card()).getByText('Deposit · #d-12'))
    assert.deepEqual(hooks.toast.mock.calls.at(-1)?.[0], { message: 'Approved · INR 8400.00 credited to Player d-11 · next one open', tone: 'ok' })
  })

  test('Reject sends the reason, or null without one', async () => {
    renderPage()
    fireEvent.click(within(card()).getByRole('button', { name: 'Reject' }))
    fireEvent.click(within(card()).getAllByRole('button', { name: 'Reject' }).at(-1) as HTMLElement)
    await waitFor(() => assert.equal(hooks.reject.mock.calls.length, 1))
    assert.deepEqual(hooks.reject.mock.calls[0][0], { variables: { input: { id: 'd-11', note: null } } })
  })

  test('a gateway pay-in has no buttons, a line instead', () => {
    list = [deposit('d-20', { gateway: { provider: 'WELIVEPAY', gateway: 'QPC', gatewayName: 'WeLivePay UPI', orderId: 'WLP-1', status: 'pending', txnRef: null, expiresAt: null } })]
    renderPage()
    within(row('d-20')).getByText('WeLivePay · awaiting payment')
    within(card()).getByText('Credited by WeLivePay when the player pays. Nothing to do here.')
    assert.equal(within(card()).queryByRole('button', { name: 'Reject' }), null)
  })

  test('a role that may only look gets one line instead of the bar', () => {
    hooks.perms = new Set(['payments.deposits:view'])
    renderPage()
    within(card()).getByText('You can see requests here, not approve them.')
    assert.equal(within(card()).queryByRole('button', { name: /Approve/ }), null)
  })

  test('a live update refetches the list', () => {
    renderPage()
    subscription?.onData?.({ data: { data: { depositRequestUpdated: { id: 'd-11' } } } })
    assert.equal(hooks.refetch.mock.calls.length, 1)
  })
})
