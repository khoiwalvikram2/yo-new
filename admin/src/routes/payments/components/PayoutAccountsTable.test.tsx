import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import pill from '@/ui/components/StatusPill.module.css'
import { PayoutAccountsTable, type PayoutAccountItem } from './PayoutAccountsTable'
import { usePayoutAccountsExport } from './usePayoutAccountsExport'

const mocks = vi.hoisted(() => ({
  exportPayoutAccounts: vi.fn(),
  toast: vi.fn(),
  formatDateTime: vi.fn((value: string, pattern?: string) => `DATETIME:${value}:${pattern}`),
}))

vi.mock('@/shared/core/useFormatDate', () => ({
  useFormatDate: () => ({ formatDateTime: mocks.formatDateTime }),
}))

vi.mock('@/ui/components/toast', () => ({ toast: mocks.toast }))

vi.mock('../utils/exportPayoutAccounts', () => ({
  exportPayoutAccountsToExcel: mocks.exportPayoutAccounts,
}))

function account(id: number | string, overrides: Partial<PayoutAccountItem> = {}): PayoutAccountItem {
  const key = String(id)
  return {
    id: key,
    userId: `user-${key}`,
    method: 'BANK',
    accountNumber: `5010023456${key}`,
    ifscCode: `HDFC000${key}`,
    bankName: 'HDFC Bank',
    accountHolderName: `Holder ${key}`,
    approvalStatus: 'PENDING',
    rejectionReason: null,
    approvedBy: null,
    approvedAt: null,
    createdAt: '2026-09-21T10:11:12.000Z',
    user: {
      id: `user-${key}`,
      name: `Player ${key}`,
      phone: `900000${key}`,
      email: `player-${key}@example.test`,
    },
    ...overrides,
  }
}

interface RenderOptions {
  items?: PayoutAccountItem[]
  fetching?: boolean
  status?: string
  onView?: (item: PayoutAccountItem) => void
  head?: ReactNode
  footer?: ReactNode
}

function renderTable({ items = [account(1)], fetching = false, status = '', onView = () => {}, head, footer }: RenderOptions = {}) {
  return render(
    <MemoryRouter>
      <PayoutAccountsTable items={items} fetching={fetching} status={status} onView={onView} head={head} footer={footer} />
    </MemoryRouter>,
  )
}

function bodyRows(): HTMLElement[] {
  return within(screen.getByRole('table', { name: 'Payout accounts' })).getAllByRole('row').slice(1)
}

/** The page's toolbar menu item, reduced to a button. */
function ExportHarness({ items, total }: { items: PayoutAccountItem[]; total: number }) {
  const { exporting, exportExcel } = usePayoutAccountsExport(items, total)
  return <button type="button" aria-busy={exporting || undefined} onClick={() => void exportExcel()}>Export Excel</button>
}

function exportButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Export Excel' }) as HTMLButtonElement
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.exportPayoutAccounts.mockResolvedValue(undefined)
})

afterEach(cleanup)

describe('PayoutAccountsTable', () => {
  test('one line per account: player, account, status on All, created; the head and footer it is given; no title', () => {
    renderTable({
      head: <div>Status tabs</div>,
      footer: <div>Server pagination</div>,
      items: [
        account(1),
        account(2, { method: 'UPI', accountNumber: 'player2@okaxis', approvalStatus: 'APPROVED', ifscCode: null, bankName: null }),
        account(3, { approvalStatus: 'REJECTED', createdAt: '' }),
      ],
    })

    const table = screen.getByRole('table', { name: 'Payout accounts' })
    assert.deepEqual(
      within(table).getAllByRole('columnheader').map((header) => header.textContent),
      ['Player', 'Account', 'Status', 'Created', 'Actions'],
    )
    assert.equal(screen.queryByRole('heading', { level: 2 }), null, 'the toolbar names the page')
    const [bank, upi, rejected] = bodyRows()
    const accountAndStatus = (row: HTMLElement) => {
      const cells = within(row).getAllByRole('cell')
      return [cells[1].textContent, cells[2].querySelector(`.${pill.pill}`)?.textContent]
    }
    assert.deepEqual(accountAndStatus(bank), ['HDFC Bank ·· 4561Holder 1', 'Pending'])
    assert.deepEqual(accountAndStatus(upi), ['UPI · player2@okaxisHolder 2', 'Approved'])
    assert.deepEqual(accountAndStatus(rejected)[1], 'Rejected')
    assert.ok(within(bank).getByText('DATETIME:2026-09-21T10:11:12.000Z:dd MMM yyyy, HH:mm'))
    assert.ok(within(rejected).getByText('—'), 'a missing date shows a dash')
    assert.ok(screen.getByText('Status tabs'))
    assert.ok(screen.getByText('Server pagination'))
    assert.equal(within(bank).queryByRole('button', { name: /^Copy / }), null, 'the copy actions are in the drawer')
  })

  test('a status tab hides the Status column', () => {
    renderTable({ status: 'PENDING' })
    assert.deepEqual(
      within(screen.getByRole('table', { name: 'Payout accounts' })).getAllByRole('columnheader').map((header) => header.textContent),
      ['Player', 'Account', 'Created', 'Actions'],
    )
  })

  test('links a user only with a real id and opens the matching row from its one icon', () => {
    const onView = vi.fn()
    const unlinked = account(2, { user: { id: '', name: 'Unlinked Player', phone: null, email: null } })
    const noUser = account(3, { user: null })
    renderTable({ items: [account(1), unlinked, noUser], onView })

    assert.equal(screen.getByRole('link', { name: 'Player 1' }).getAttribute('href'), '/players/profile/user-1')
    assert.ok(screen.getByText('9000001'), 'the table prefers the phone')
    assert.equal(screen.getByText('Unlinked Player').closest('a'), null)
    assert.equal(document.querySelector('a[href*="undefined"]'), null)
    assert.ok(within(bodyRows()[2]).getByText('N/A'))

    fireEvent.click(screen.getByRole('button', { name: 'View details for payout account 2' }))
    assert.equal(onView.mock.calls.length, 1)
    assert.ok(onView.mock.calls[0][0] === unlinked)
  })

  test('keeps rows visible during a refetch', () => {
    renderTable({ fetching: true, items: [account(7)] })
    assert.ok(screen.getByText('Player 7'))
    assert.equal(screen.getByRole('table', { name: 'Payout accounts' }).getAttribute('aria-busy'), 'true')
  })

  test('shows the loading and empty states', () => {
    const view = renderTable({ fetching: true, items: [] })
    assert.match(screen.getByRole('status').textContent ?? '', /Loading Payout accounts/)
    view.rerender(
      <MemoryRouter>
        <PayoutAccountsTable items={[]} fetching={false} status="" onView={() => {}} />
      </MemoryRouter>,
    )
    assert.ok(screen.getByText('No payout accounts found'))
  })
})

describe('usePayoutAccountsExport', () => {
  test('says there is nothing to export without rows', () => {
    render(<ExportHarness items={[]} total={0} />)
    fireEvent.click(exportButton())
    assert.equal(mocks.exportPayoutAccounts.mock.calls.length, 0)
    assert.deepEqual(mocks.toast.mock.calls[0][0], { title: 'No Data', message: 'There are no payout accounts to export.', tone: 'warn' })
  })

  test('exports the rows on screen with the server total and the legacy success copy', async () => {
    const rows = [account(1), account(2)]
    render(<ExportHarness items={rows} total={40} />)
    fireEvent.click(exportButton())

    await waitFor(() => assert.equal(mocks.toast.mock.calls.length, 1))
    assert.ok(mocks.exportPayoutAccounts.mock.calls[0][0] === rows)
    assert.equal(mocks.exportPayoutAccounts.mock.calls[0][1], 40)
    assert.deepEqual(mocks.toast.mock.calls[0][0], { title: 'Export Complete', message: 'Payout accounts exported to Excel successfully.', tone: 'ok' })
    await waitFor(() => assert.equal(exportButton().getAttribute('aria-busy'), null))
  })

  test.each([
    ['an Error', new Error('Workbook save failed'), 'Workbook save failed'],
    ['a non-Error rejection', 'offline', 'Something went wrong during export.'],
  ])('reports %s and clears the exporting state', async (_case, failure, copy) => {
    mocks.exportPayoutAccounts.mockRejectedValueOnce(failure)
    render(<ExportHarness items={[account(1)]} total={1} />)
    fireEvent.click(exportButton())

    await waitFor(() => assert.equal(mocks.toast.mock.calls.length, 1))
    assert.deepEqual(mocks.toast.mock.calls[0][0], { title: 'Export Failed', message: copy, tone: 'error' })
    await waitFor(() => assert.equal(exportButton().getAttribute('aria-busy'), null))
  })
})
