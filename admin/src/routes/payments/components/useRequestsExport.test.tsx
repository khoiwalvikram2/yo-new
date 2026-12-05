import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ADMIN_DEPOSIT_REQUESTS } from '@/lib/graphql/deposits'
import { ADMIN_WITHDRAWAL_REQUESTS } from '@/lib/graphql/withdrawals'
import { Button } from '@/ui/components/Button'
import type { DepositRequest } from '../depositRequestsModel'
import type { WithdrawalRequest, WithdrawalRequestsFilter } from '../withdrawalRequestsModel'
import {
  useDepositRequestsExport,
  useWithdrawalRequestsExport,
  type DepositRequestsExportFilter,
  type RequestsExport,
} from './useRequestsExport'

/* The queues' Export Excel moved from the table card into the toolbar's "…" menu (2026-12-05); these are the
   table's export tests, run through the hook the page now calls, behind a button standing in for the menu item. */

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  exportWithdrawals: vi.fn(),
  exportDeposits: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  return { ...actual, useApolloClient: () => ({ query: mocks.query }) }
})
vi.mock('@/ui/components/toast', () => ({ toast: mocks.toast }))
vi.mock('../utils/exportWithdrawals', () => ({ exportWithdrawalsToExcel: mocks.exportWithdrawals }))
vi.mock('../utils/exportDeposits', () => ({ exportDepositsToExcel: mocks.exportDeposits }))

function ExportButton({ state }: { state: RequestsExport }) {
  return (
    <Button loading={state.exporting} disabled={state.disabled} onClick={() => void state.run()}>
      Export Excel
    </Button>
  )
}

function exportButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Export Excel' }) as HTMLButtonElement
}

afterEach(cleanup)

describe('useWithdrawalRequestsExport', () => {
  const FILTER: WithdrawalRequestsFilter = { status: 'PENDING', query: 'player', fromDate: '2026-09-01', toDate: '2026-09-30' }

  function request(id: number | string): WithdrawalRequest {
    const key = String(id)
    return {
      id: key, userId: `user-${key}`, amount: Number(id) || 100, currency: 'INR', status: 'PENDING', reviewerId: null, reviewedAt: null,
      note: null, createdAt: '2026-09-21T10:11:12.000Z', updatedAt: '2026-09-21T10:11:12.000Z', account: null, user: null,
    }
  }

  function Harness({ total, fetching = false }: { total: number; fetching?: boolean }) {
    return <ExportButton state={useWithdrawalRequestsExport(total, FILTER, fetching)} />
  }

  function queryResult(items: WithdrawalRequest[], total: number, error?: Error) {
    return { data: { adminWithdrawalRequests: { items, total } }, error }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.query.mockResolvedValue(queryResult([request(1)], 1))
    mocks.exportWithdrawals.mockResolvedValue(undefined)
  })

  test('is off while the list refetches', () => {
    render(<Harness total={7} fetching />)
    assert.equal(exportButton().disabled, true)
  })

  test('is off and never queries when the server total is zero', () => {
    render(<Harness total={0} />)
    const button = exportButton()
    assert.equal(button.disabled, true)
    fireEvent.click(button)

    assert.equal(mocks.query.mock.calls.length, 0)
    assert.equal(mocks.exportWithdrawals.mock.calls.length, 0)
    assert.equal(mocks.toast.mock.calls.length, 0)
  })

  test('exports one network-only batch with the exact query input and singular success copy', async () => {
    const only = request(41)
    mocks.query.mockResolvedValue(queryResult([only], 1))
    render(<Harness total={1} />)
    fireEvent.click(exportButton())

    await waitFor(() => assert.equal(mocks.exportWithdrawals.mock.calls.length, 1))
    assert.deepEqual(mocks.query.mock.calls.map(([options]) => options), [{
      query: ADMIN_WITHDRAWAL_REQUESTS,
      variables: { input: { ...FILTER, offset: 0, limit: 500 } },
      fetchPolicy: 'network-only',
    }])
    assert.deepEqual(mocks.exportWithdrawals.mock.calls[0], [[only], 1])
    await waitFor(() => assert.deepEqual(mocks.toast.mock.calls.at(-1)?.[0], {
      title: 'Export Complete',
      message: '1 withdrawal request exported to Excel.',
      tone: 'ok',
    }))
    assert.ok(exportButton().getAttribute('aria-busy') === null)
  })

  test('follows changing server totals and advances by the actual returned batch length', async () => {
    const first = Array.from({ length: 501 }, (_, index) => request(`a-${index}`))
    const second = [request('b-0')]
    mocks.query
      .mockResolvedValueOnce(queryResult(first, 1_200))
      .mockResolvedValueOnce(queryResult(second, 502))
    render(<Harness total={1_500} />)
    fireEvent.click(exportButton())

    await waitFor(() => assert.equal(mocks.exportWithdrawals.mock.calls.length, 1))
    assert.deepEqual(mocks.query.mock.calls.map(([options]) => options.variables.input.offset), [0, 501])
    assert.ok(mocks.query.mock.calls.every(([options]) => options.variables.input.limit === 500))
    assert.equal(mocks.exportWithdrawals.mock.calls[0][0].length, 502)
    assert.equal(mocks.exportWithdrawals.mock.calls[0][1], 502)
    assert.deepEqual(mocks.toast.mock.calls.at(-1)?.[0], {
      title: 'Export Complete',
      message: '502 withdrawal requests exported to Excel.',
      tone: 'ok',
    })
  })

  test('writes a short first page, but warns and skips the writer for an empty fetch', async () => {
    const short = [request(8), request(9)]
    mocks.query.mockResolvedValueOnce(queryResult(short, 99))
    render(<Harness total={99} />)
    fireEvent.click(exportButton())
    await waitFor(() => assert.equal(mocks.exportWithdrawals.mock.calls.length, 1))
    assert.deepEqual(mocks.exportWithdrawals.mock.calls[0], [short, 2])
    await waitFor(() => assert.ok(exportButton().getAttribute('aria-busy') === null))

    vi.clearAllMocks()
    mocks.query.mockResolvedValueOnce(queryResult([], 99))
    fireEvent.click(exportButton())
    await waitFor(() => assert.equal(mocks.toast.mock.calls.length, 1))
    assert.equal(mocks.exportWithdrawals.mock.calls.length, 0)
    assert.deepEqual(mocks.toast.mock.calls[0][0], {
      title: 'No Data',
      message: 'There are no withdrawal requests to export.',
      tone: 'warn',
    })
  })

  test.each([
    ['GraphQL result error', () => Promise.resolve(queryResult([], 4, new Error('GraphQL export failed'))), 'GraphQL export failed'],
    ['query rejection', () => Promise.reject(new Error('Network export failed')), 'Network export failed'],
    ['non-Error rejection', () => Promise.reject('offline'), 'Something went wrong during export.'],
  ])('reports %s and always clears the exporting state', async (_case, result, copy) => {
    mocks.query.mockImplementationOnce(result)
    render(<Harness total={4} />)
    fireEvent.click(exportButton())

    await waitFor(() => assert.deepEqual(mocks.toast.mock.calls.at(-1)?.[0], { title: 'Export Failed', message: copy, tone: 'error' }))
    assert.equal(mocks.exportWithdrawals.mock.calls.length, 0)
    await waitFor(() => assert.ok(exportButton().getAttribute('aria-busy') === null))
  })

  test('reports a writer rejection and resets the loading state', async () => {
    mocks.query.mockResolvedValueOnce(queryResult([request(1), request(2)], 2))
    mocks.exportWithdrawals.mockRejectedValueOnce(new Error('Workbook save failed'))
    render(<Harness total={2} />)
    fireEvent.click(exportButton())

    await waitFor(() => assert.equal(exportButton().getAttribute('aria-busy'), 'true'))
    await waitFor(() => assert.deepEqual(mocks.toast.mock.calls.at(-1)?.[0], { title: 'Export Failed', message: 'Workbook save failed', tone: 'error' }))
    assert.equal(mocks.exportWithdrawals.mock.calls.length, 1)
    await waitFor(() => assert.ok(exportButton().getAttribute('aria-busy') === null))
  })
})

describe('useDepositRequestsExport', () => {
  const FILTER: DepositRequestsExportFilter = { status: 'PENDING', method: 'UPI', query: 'player', fromDate: '2026-09-01', toDate: '2026-09-30' }

  function request(id: number | string): DepositRequest {
    const key = String(id)
    return {
      id: key, userId: `user-${key}`, amount: Number(id) || 100, currency: 'INR', method: 'UPI', utr: `UTR-${key}`, referenceId: `REF-${key}`,
      proofKey: 'inline', hasProof: true, status: 'PENDING', reviewerId: null, reviewedAt: null, note: null, walletTxnId: null,
      createdAt: '2026-09-21T10:11:12.000Z', updatedAt: '2026-09-21T10:11:12.000Z', user: null,
    }
  }

  function Harness({ total, fetching = false }: { total: number; fetching?: boolean }) {
    return <ExportButton state={useDepositRequestsExport(total, FILTER, fetching)} />
  }

  function queryResult(items: DepositRequest[], total: number, error?: Error) {
    return { data: { adminDepositRequests: { items, total } }, error }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.query.mockResolvedValue(queryResult([request(1)], 1))
    mocks.exportDeposits.mockResolvedValue(undefined)
  })

  test('is off while the list refetches, and off without querying when the server total is zero', () => {
    const view = render(<Harness total={7} fetching />)
    assert.equal(exportButton().disabled, true)
    view.rerender(<Harness total={0} />)
    fireEvent.click(exportButton())
    assert.equal(exportButton().disabled, true)
    assert.equal(mocks.query.mock.calls.length, 0)
    assert.equal(mocks.exportDeposits.mock.calls.length, 0)
    assert.equal(mocks.toast.mock.calls.length, 0)
  })

  test('exports one network-only batch with the exact query input and singular success copy', async () => {
    const only = request(41)
    mocks.query.mockResolvedValue(queryResult([only], 1))
    render(<Harness total={1} />)
    fireEvent.click(exportButton())

    await waitFor(() => assert.equal(mocks.exportDeposits.mock.calls.length, 1))
    assert.deepEqual(mocks.query.mock.calls.map(([options]) => options), [{
      query: ADMIN_DEPOSIT_REQUESTS,
      variables: { input: { ...FILTER, offset: 0, limit: 500 } },
      fetchPolicy: 'network-only',
    }])
    assert.deepEqual(mocks.exportDeposits.mock.calls[0], [[only], 1])
    await waitFor(() => assert.deepEqual(mocks.toast.mock.calls.at(-1)?.[0], {
      title: 'Export Complete',
      message: '1 deposit request exported to Excel.',
      tone: 'ok',
    }))
  })

  test('follows changing server totals, warns for an empty fetch, and reports a writer rejection', async () => {
    const first = Array.from({ length: 501 }, (_, index) => request(`a-${index}`))
    const second = [request('b-0')]
    mocks.query
      .mockResolvedValueOnce(queryResult(first, 1_200))
      .mockResolvedValueOnce(queryResult(second, 502))
    render(<Harness total={1_500} />)
    fireEvent.click(exportButton())
    await waitFor(() => assert.equal(mocks.exportDeposits.mock.calls.length, 1))
    assert.deepEqual(mocks.query.mock.calls.map(([options]) => options.variables.input.offset), [0, 501])
    assert.deepEqual(mocks.exportDeposits.mock.calls[0], [[...first, ...second], 502])
    assert.deepEqual(mocks.toast.mock.calls.at(-1)?.[0], { title: 'Export Complete', message: '502 deposit requests exported to Excel.', tone: 'ok' })
    await waitFor(() => assert.ok(exportButton().getAttribute('aria-busy') === null))

    vi.clearAllMocks()
    mocks.query.mockResolvedValueOnce(queryResult([], 99))
    fireEvent.click(exportButton())
    await waitFor(() => assert.equal(mocks.toast.mock.calls.length, 1))
    assert.equal(mocks.exportDeposits.mock.calls.length, 0)
    assert.deepEqual(mocks.toast.mock.calls[0][0], { title: 'No Data', message: 'There are no deposit requests to export.', tone: 'warn' })

    vi.clearAllMocks()
    mocks.query.mockResolvedValueOnce(queryResult([request(1), request(2)], 2))
    mocks.exportDeposits.mockRejectedValueOnce(new Error('Workbook save failed'))
    fireEvent.click(exportButton())
    await waitFor(() => assert.deepEqual(mocks.toast.mock.calls.at(-1)?.[0], { title: 'Export Failed', message: 'Workbook save failed', tone: 'error' }))
    await waitFor(() => assert.ok(exportButton().getAttribute('aria-busy') === null))
  })

  test.each([
    ['GraphQL result error', () => Promise.resolve(queryResult([], 4, new Error('GraphQL export failed'))), 'GraphQL export failed'],
    ['query rejection', () => Promise.reject(new Error('Network export failed')), 'Network export failed'],
    ['non-Error rejection', () => Promise.reject('offline'), 'Something went wrong during export.'],
  ])('reports %s and always clears the exporting state', async (_case, result, copy) => {
    mocks.query.mockImplementationOnce(result)
    render(<Harness total={4} />)
    fireEvent.click(exportButton())

    await waitFor(() => assert.deepEqual(mocks.toast.mock.calls.at(-1)?.[0], { title: 'Export Failed', message: copy, tone: 'error' }))
    assert.equal(mocks.exportDeposits.mock.calls.length, 0)
    await waitFor(() => assert.ok(exportButton().getAttribute('aria-busy') === null))
  })
})
