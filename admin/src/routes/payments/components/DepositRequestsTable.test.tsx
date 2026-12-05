import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PHONE_MAX } from '@/ui/components/usePhonePresentation'
import pill from '@/ui/components/StatusPill.module.css'
import type { DepositRequest } from '../DepositRequests'
import { DepositRequestsTable } from './DepositRequestsTable'

/* The queue's table (2026-12-05, the mockup's page=queue): one line per cell plus at most one secondary line,
   Status only where the rows mix statuses, Waiting on the Pending tab. The reference ID and the payment proof
   are in the drawer (DepositRequests.test.tsx); Export is in the toolbar's "…" menu (useRequestsExport.test.tsx). */

const mocks = vi.hoisted(() => ({
  getCurrencySymbol: vi.fn((currency?: string) => (currency === 'INR' ? '₹' : '$')),
  formatDateTime: vi.fn((value: string, pattern?: string) => `DATETIME:${value}:${pattern}`),
}))

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({ getCurrencySymbol: mocks.getCurrencySymbol }),
}))

vi.mock('@/shared/core/useFormatDate', () => ({
  useFormatDate: () => ({ formatDateTime: mocks.formatDateTime }),
}))

// 10:00 UTC; request(n) below was made at 09:08 UTC, 52 minutes before.
const NOW = new Date('2026-12-05T10:00:00.000Z')

function request(id: number | string, overrides: Partial<DepositRequest> = {}): DepositRequest {
  const key = String(id)
  return {
    id: key,
    userId: `user-${key}`,
    amount: Number(id) || 100,
    currency: 'INR',
    method: 'UPI',
    utr: `UTR-${key}`,
    referenceId: `REF-${key}`,
    proofKey: 'inline',
    hasProof: true,
    status: 'PENDING',
    reviewerId: null,
    reviewedAt: null,
    note: null,
    walletTxnId: null,
    createdAt: '2026-12-05T09:08:00.000Z',
    updatedAt: '2026-12-05T09:08:00.000Z',
    user: {
      id: `user-${key}`,
      name: `Player ${key}`,
      email: `player-${key}@example.test`,
      phone: `900000${key}`,
    },
    ...overrides,
  }
}

const AWAITING_GATEWAY: DepositRequest['gateway'] = {
  provider: 'welivepay',
  gateway: 'QPC',
  gatewayName: 'QPC',
  orderId: 'order-1',
  status: 'pending',
  txnRef: null,
  expiresAt: null,
}

interface RenderOptions {
  requests?: DepositRequest[]
  fetching?: boolean
  status?: string
  onView?: (item: DepositRequest) => void
  footer?: React.ReactNode
  openId?: string
}

function renderTable({ requests = [request(1)], fetching = false, status = 'PENDING', onView = () => {}, footer, openId }: RenderOptions = {}) {
  return render(
    <MemoryRouter>
      <DepositRequestsTable
        requests={requests}
        fetching={fetching}
        status={status}
        head={<div>Queue head</div>}
        onView={onView}
        openId={openId}
        footer={footer}
      />
    </MemoryRouter>,
  )
}

function headers(): string[] {
  return within(screen.getByRole('table', { name: 'Deposit requests' })).getAllByRole('columnheader').map((header) => header.textContent ?? '')
}

function rows(): HTMLElement[] {
  return within(screen.getByRole('table', { name: 'Deposit requests' })).getAllByRole('row').slice(1)
}

const realMatchMedia = window.matchMedia

function mockPhone(on: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: on && query === `(max-width: ${PHONE_MAX}px)`,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: realMatchMedia })
})

describe('DepositRequestsTable', () => {
  test('reads one line per cell on the Pending tab: player, amount, method with its UTR, waiting', () => {
    renderTable({
      footer: <div>Server pagination</div>,
      requests: [
        request(1),
        request(2, {
          method: 'BANK_TRANSFER',
          utr: null,
          amount: 2500.5,
          user: { id: 'user-2', name: '', email: 'fallback@example.test', phone: null },
        }),
      ],
    })

    assert.deepEqual(headers(), ['Player', 'Amount', 'Method', 'Waiting', 'Actions'])
    assert.ok(screen.queryByRole('heading', { name: 'Deposit Requests' }) === null, 'the toolbar holds the title')
    assert.ok(screen.queryByText('2 requests') === null)
    assert.ok(screen.getByText('Queue head'))
    assert.ok(screen.getByText('Server pagination'))

    const [first, second] = rows()
    assert.ok(within(first).getByText('Player 1'))
    assert.ok(within(first).getByText('9000001'))
    assert.ok(within(first).getByTitle('₹1'))
    assert.ok(within(first).getByText('UPI'))
    assert.ok(within(first).getByText('UTR UTR-1'), 'the UTR is the method’s second line')
    assert.ok(within(first).getByText('52 min'))
    assert.ok(within(first).queryByText('REF-1') === null, 'the reference ID is in the drawer')
    assert.ok(within(first).queryByText(/^#1$/) === null, 'the request ID is in the drawer')

    assert.ok(within(second).getByText('N/A'))
    assert.ok(within(second).getByText('fallback@example.test'))
    assert.ok(within(second).getByTitle('₹2,500.50'))
    assert.ok(within(second).getByText('BANK TRANSFER'))
    assert.ok(within(second).queryByText(/^UTR/) === null, 'no UTR line when the player gave none')
  })

  test('labels a crypto deposit and cuts its long TxID to its ends, the whole hash on hover', () => {
    const hash = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
    renderTable({ requests: [request(3, { method: 'CRYPTO', utr: hash, referenceId: hash })] })
    assert.ok(screen.getByText('Crypto (USDT)'))
    const cut = screen.getByText('TxID a1b2c3d4e5…7e8f90')
    assert.equal(cut.getAttribute('title'), hash)
    assert.ok(screen.queryByText('CRYPTO') === null)
  })

  test('shows Status on the All tab, and on a tab where a gateway pay-in reads its own state', () => {
    const view = renderTable({
      status: '',
      requests: [request(1), request(2, { status: 'APPROVED' })],
    })
    assert.deepEqual(headers(), ['Player', 'Amount', 'Method', 'Status', 'Created', 'Actions'])
    assert.ok(screen.getByText('Approved').closest(`.${pill.pill}`), 'the status stays a status pill')
    assert.equal(screen.getAllByText('DATETIME:2026-12-05T09:08:00.000Z:dd MMM yyyy, HH:mm').length, 2)

    view.rerender(
      <MemoryRouter>
        <DepositRequestsTable
          requests={[request(1), request(2, { gateway: AWAITING_GATEWAY })]}
          fetching={false}
          status="PENDING"
          onView={() => {}}
        />
      </MemoryRouter>,
    )
    assert.deepEqual(headers(), ['Player', 'Amount', 'Method', 'Status', 'Waiting', 'Actions'])
    assert.ok(screen.getByText('Awaiting payment'))
    assert.ok(screen.getByText('Gateway · QPC'))

    view.rerender(
      <MemoryRouter>
        <DepositRequestsTable requests={[request(1, { status: 'REJECTED' })]} fetching={false} status="REJECTED" onView={() => {}} />
      </MemoryRouter>,
    )
    assert.deepEqual(headers(), ['Player', 'Amount', 'Method', 'Created', 'Actions'])
  })

  test('keeps a real player link only when the row has a player id, and opens a request from its row or its one action', () => {
    const onView = vi.fn()
    const withoutId = request(2, { user: { id: '', name: 'Unlinked Player', email: null, phone: null } })
    renderTable({ requests: [request(1), withoutId], onView, openId: '1' })

    assert.equal(screen.getByRole('link', { name: 'Player 1' }).getAttribute('href'), '/players/profile/user-1')
    assert.ok(screen.getByText('Unlinked Player').closest('a') === null)

    fireEvent.click(screen.getByRole('button', { name: 'View details for deposit 2' }))
    assert.equal(onView.mock.calls.length, 1)
    assert.ok(onView.mock.calls[0][0] === withoutId)

    fireEvent.click(within(rows()[0]).getByText('UTR UTR-1'))
    assert.equal(onView.mock.calls.length, 2)
    assert.equal(onView.mock.calls[1][0].id, '1')
  })

  test('reads no payment proof in the list: one action per row, the proof is in the drawer', () => {
    renderTable({ requests: [request('inline'), request('manual', { proofKey: 'manual', hasProof: false })] })
    assert.ok(screen.queryByRole('button', { name: /^View payment proof/ }) === null)
    assert.ok(screen.queryByRole('columnheader', { name: 'Proof' }) === null)
    assert.equal(rows().filter((row) => within(row).queryAllByRole('button').length > 1).length, 0)
  })

  test('keeps old rows and actions visible during refetch', () => {
    renderTable({ fetching: true, requests: [request(7)] })
    assert.ok(screen.getByText('Player 7'))
    assert.ok(screen.getByRole('button', { name: 'View details for deposit 7' }))
    assert.ok(screen.queryByRole('status') === null)
    assert.equal(screen.getByRole('table', { name: 'Deposit requests' }).getAttribute('aria-busy'), 'true')
  })

  test('shows the shared initial loading and empty states without fabricating rows', () => {
    const view = renderTable({ fetching: true, requests: [] })
    assert.ok(screen.getByRole('status').textContent?.includes('Loading Deposit requests'))

    view.rerender(
      <MemoryRouter>
        <DepositRequestsTable requests={[]} fetching={false} status="PENDING" onView={() => {}} />
      </MemoryRouter>,
    )
    assert.ok(screen.getByText('No deposit requests found'))
    assert.ok(screen.queryByRole('button', { name: /View details for deposit/ }) === null)
  })

  test('draws each request as one tappable card on a phone', () => {
    mockPhone(true)
    const onView = vi.fn()
    renderTable({ requests: [request(1)], onView })

    const list = screen.getByRole('list', { name: 'Deposit requests' })
    const card = within(list).getByRole('button')
    assert.ok(within(card).getByText('Player 1'))
    assert.ok(within(card).getByTitle('₹1'))
    assert.ok(within(card).getByText('UPI · 52 min'))
    fireEvent.click(card)
    assert.equal(onView.mock.calls.length, 1)
  })
})
