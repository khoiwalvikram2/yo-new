import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PHONE_MAX } from '@/ui/components/usePhonePresentation'
import { WithdrawalRequestsTable, type WithdrawalRequest } from './WithdrawalRequestsTable'

/* The queue's table (2026-12-05, the mockup's page=queue): one line per cell, Status only on the All tab,
   Waiting on the Pending tab, the account's full details and copy actions in the drawer, Export in the
   toolbar's "…" menu (useRequestsExport.test.tsx). */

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

function request(id: number | string, overrides: Partial<WithdrawalRequest> = {}): WithdrawalRequest {
  const key = String(id)
  return {
    id: key,
    userId: `user-${key}`,
    amount: Number(id) || 100,
    currency: 'INR',
    status: 'PENDING',
    reviewerId: null,
    reviewedAt: null,
    note: null,
    createdAt: '2026-12-05T09:08:00.000Z',
    updatedAt: '2026-12-05T09:08:00.000Z',
    account: {
      id: `acc-${key}`,
      method: 'BANK',
      accountNumber: `00011122${key}`,
      ifscCode: `HDFC000${key}`,
      bankName: 'HDFC Bank',
      accountHolderName: `Holder ${key}`,
    },
    user: {
      id: `user-${key}`,
      name: `Player ${key}`,
      email: `player-${key}@example.test`,
      phone: `900000${key}`,
    },
    ...overrides,
  }
}

interface RenderOptions {
  requests?: WithdrawalRequest[]
  fetching?: boolean
  status?: string
  onView?: (item: WithdrawalRequest) => void
  footer?: React.ReactNode
  openId?: string
}

function renderTable({ requests = [request(1)], fetching = false, status = 'PENDING', onView = () => {}, footer, openId }: RenderOptions = {}) {
  return render(
    <MemoryRouter>
      <WithdrawalRequestsTable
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
  return within(screen.getByRole('table', { name: 'Withdrawal requests' })).getAllByRole('columnheader').map((header) => header.textContent ?? '')
}

function rows(): HTMLElement[] {
  return within(screen.getByRole('table', { name: 'Withdrawal requests' })).getAllByRole('row').slice(1)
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

describe('WithdrawalRequestsTable', () => {
  test('reads one line per cell on the Pending tab: player, amount, account, waiting; the card repeats no title', () => {
    renderTable({
      footer: <div>Server pagination</div>,
      requests: [
        request(1),
        request(2, { amount: 1250.5, user: { id: 'user-2', name: '', email: 'fallback@example.test', phone: null } }),
      ],
    })

    assert.deepEqual(headers(), ['Player', 'Amount', 'Method', 'Waiting', 'Actions'])
    assert.ok(screen.queryByRole('heading', { name: 'Withdrawal Requests' }) === null, 'the toolbar holds the title')
    assert.ok(screen.getByText('Queue head'), 'the status tabs and search head the card')
    assert.ok(screen.getByText('Server pagination'))

    const [first, second] = rows()
    assert.ok(within(first).getByText('Player 1'))
    assert.ok(within(first).getByText('9000001'), 'the phone is the second line')
    assert.ok(within(first).getByTitle('₹1'), 'the amount is the kit Money')
    assert.ok(within(first).getByText('HDFC Bank ·· 1221'))
    assert.ok(within(first).getByText('52 min'))
    assert.ok(within(first).queryByText(/^#1$/) === null, 'the request ID is in the drawer')

    assert.ok(within(second).getByText('N/A'))
    assert.ok(within(second).getByText('fallback@example.test'))
    assert.ok(within(second).getByTitle('₹1,250.50'), 'paise are kept when there are some')
  })

  test('shows Status only on the All tab, and Created in place of Waiting off the Pending tab', () => {
    const view = renderTable({
      status: '',
      requests: [
        request(1),
        request(2, { status: 'PROCESSING' }),
        request(3, { status: 'ON_HOLD' as WithdrawalRequest['status'], account: null }),
      ],
    })
    assert.deepEqual(headers(), ['Player', 'Amount', 'Method', 'Status', 'Created', 'Actions'])
    assert.ok(screen.getByText('Pending'))
    assert.ok(screen.getByText('Processing'))
    assert.ok(screen.getByText('ON_HOLD'), 'an unknown status keeps its server value instead of reading Cancelled')
    assert.equal(screen.getAllByText('DATETIME:2026-12-05T09:08:00.000Z:dd MMM yyyy, HH:mm').length, 3)

    view.rerender(
      <MemoryRouter>
        <WithdrawalRequestsTable requests={[request(1, { status: 'COMPLETED' })]} fetching={false} status="COMPLETED" onView={() => {}} />
      </MemoryRouter>,
    )
    assert.deepEqual(headers(), ['Player', 'Amount', 'Method', 'Created', 'Actions'])
  })

  test('names the account in one short line; its holder, number, IFSC and copy actions are left to the drawer', () => {
    renderTable({
      requests: [
        request(1),
        request(2, { account: { id: 'acc-2', method: 'UPI', accountNumber: 'player2@okbank', accountHolderName: undefined } }),
        request(3, { account: { id: 'acc-3', method: 'BANK', accountNumber: '', ifscCode: undefined, accountHolderName: 'Holder 3' } }),
        request(4, { account: null }),
      ],
    })

    const [bank, upi, emptyBank, noAccount] = rows()
    assert.ok(within(bank).getByText('HDFC Bank ·· 1221'))
    assert.equal(within(bank).getByText('HDFC Bank ·· 1221').getAttribute('title'), 'Holder 1 · 000111221 · HDFC0001')
    assert.ok(within(bank).queryByText('Holder 1') === null)
    assert.ok(within(bank).queryByRole('button', { name: /^Copy/ }) === null)
    assert.ok(within(upi).getByText('UPI · player2@okbank'))
    assert.ok(within(emptyBank).getByText('Bank'))
    assert.ok(within(noAccount).getByText('—'))
  })

  test('marks an account the player deleted with a Deleted pill beside its line, and only that account', () => {
    renderTable({
      status: '',
      requests: [
        request(1, {
          status: 'COMPLETED',
          account: {
            id: 'acc-1',
            method: 'BANK',
            accountNumber: '000111221',
            ifscCode: 'HDFC0001',
            accountHolderName: 'Holder 1',
            deletedAt: '2026-11-04T06:15:00.000Z',
          },
        }),
        request(2),
        request(3, { account: { id: 'acc-3', method: 'UPI', accountNumber: 'player3@okbank', accountHolderName: 'Holder 3', deletedAt: null } }),
      ],
    })

    const [deleted, live, liveNull] = rows()
    const pill = within(deleted).getByText('Deleted')
    assert.equal(pill.closest('[title]')?.getAttribute('title'), 'The player deleted this payout account')
    assert.ok(within(deleted).getByText('Bank ·· 1221'), 'the deleted account is still shown')
    assert.ok(within(deleted).getByText('Completed'))
    assert.ok(within(live).queryByText('Deleted') === null, 'an account without deletedAt is not marked')
    assert.ok(within(liveNull).queryByText('Deleted') === null, 'deletedAt null is a live account')
  })

  test('links a player only when the row has a player id, and opens a request from its row or its one action', () => {
    const onView = vi.fn()
    const withoutId = request(2, { user: { id: '', name: 'Unlinked Player', email: null, phone: null } })
    renderTable({ requests: [request(1), withoutId], onView, openId: '2' })

    assert.equal(screen.getByRole('link', { name: 'Player 1' }).getAttribute('href'), '/players/profile/user-1')
    assert.ok(screen.getByText('Unlinked Player').closest('a') === null)
    assert.ok(document.querySelector('a[href*="undefined"]') === null)

    fireEvent.click(screen.getByRole('button', { name: 'View details for withdrawal 2' }))
    assert.equal(onView.mock.calls.length, 1)
    assert.ok(onView.mock.calls[0][0] === withoutId)

    fireEvent.click(within(rows()[0]).getByText('HDFC Bank ·· 1221'))
    assert.equal(onView.mock.calls.length, 2)
    assert.equal(onView.mock.calls[1][0].id, '1')
    assert.equal(rows().filter((row) => within(row).queryAllByRole('button').length > 1).length, 0, 'one visible action per row')
  })

  test('warms the waiting time as a request nears the hour, and stays quiet while it is fresh', () => {
    renderTable({
      requests: [
        request(1),
        request(2, { createdAt: '2026-12-05T09:30:00.000Z' }),
        request(3, { createdAt: '2026-12-05T09:55:00.000Z' }),
        request(4, { createdAt: '2026-12-04T07:00:00.000Z' }),
      ],
    })
    const [hot, warm, fresh, old] = rows()
    assert.ok(within(hot).getByRole('img', { name: '52 of the 60 minute target' }))
    assert.ok(within(warm).getByText('30 min'))
    assert.ok(within(warm).getByRole('img', { name: '30 of the 60 minute target' }))
    assert.ok(within(fresh).getByText('5 min'))
    assert.ok(within(fresh).queryByRole('img') === null)
    assert.ok(within(old).getByText('1 d 3 h'))
  })

  test('keeps old rows and actions visible during a refetch', () => {
    renderTable({ fetching: true, requests: [request(7)] })

    assert.ok(screen.getByText('Player 7'))
    assert.ok(screen.getByRole('button', { name: 'View details for withdrawal 7' }))
    assert.equal(screen.getByRole('table', { name: 'Withdrawal requests' }).getAttribute('aria-busy'), 'true')
  })

  test('shows the shared initial loading and empty states without fabricating rows', () => {
    const view = renderTable({ fetching: true, requests: [] })
    assert.ok(screen.getByRole('status').textContent?.includes('Loading Withdrawal requests'))

    view.rerender(
      <MemoryRouter>
        <WithdrawalRequestsTable requests={[]} fetching={false} status="PENDING" onView={() => {}} />
      </MemoryRouter>,
    )
    assert.ok(screen.getByText('No withdrawal requests found'))
    assert.ok(screen.queryByRole('button', { name: /View details for withdrawal/ }) === null)
  })

  test('draws each request as one tappable card on a phone', () => {
    mockPhone(true)
    const onView = vi.fn()
    renderTable({ requests: [request(1)], onView })

    const list = screen.getByRole('list', { name: 'Withdrawal requests' })
    const card = within(list).getByRole('button')
    assert.ok(within(card).getByText('Player 1'))
    assert.ok(within(card).getByTitle('₹1'))
    assert.ok(within(card).getByText('HDFC Bank ·· 1221 · 52 min'))
    fireEvent.click(card)
    assert.equal(onView.mock.calls.length, 1)
  })
})
