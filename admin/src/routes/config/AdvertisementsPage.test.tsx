import type { ReactNode } from 'react'
import type { DocumentNode } from 'graphql'
import assert from 'node:assert/strict'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, afterEach, describe, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { PageEyebrowProvider } from '@/shell/PageEyebrowContext'
import { ToolbarProbe } from '../settlement/ToolbarProbe'
import type { ConfirmOptions } from '@/ui/components/confirm'
import AdvertisementsPage from './AdvertisementsPage'

const mocks = vi.hoisted(() => ({
  allowed: true, loading: false, error: undefined as Error | undefined,
  refetch: vi.fn(), mutation: vi.fn(), toast: vi.fn(), confirm: vi.fn(), compress: vi.fn(),
  query: vi.fn(), export: vi.fn(), exportOptions: undefined as unknown,
  mutationOptions: new Map<string, unknown>(),
  rows: [
    { id: 'banner', title: 'Welcome bonus', subtitle: 'New players', type: 'BANNER', status: 'ACTIVE', deviceType: 'BOTH', imageUrl: 'https://example.test/welcome.png', url: '/bonuses', order: 1, createdAt: '2026-01-01' },
    { id: 'sports', title: 'Sports promo', subtitle: 'Cricket', type: 'PROMOTIONAL', status: 'INACTIVE', deviceType: 'MOBILE', imageUrl: 'https://example.test/sports.png', url: null, order: 2 },
  ],
}))

vi.mock('@apollo/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('@apollo/client')>(),
  useQuery: (document: DocumentNode, options: { variables?: { status?: string }; errorPolicy?: string }) => {
    mocks.query(document, options)
    return { data: { advertisements: mocks.rows.filter((row) => !options.variables?.status || row.status === options.variables.status) },
      loading: mocks.loading, error: mocks.error, refetch: mocks.refetch }
  },
  useMutation: (document: DocumentNode, hookOptions?: unknown) => {
    const operation = document.definitions.find((item) => item.kind === 'OperationDefinition')
    mocks.mutationOptions.set(operation?.kind === 'OperationDefinition' ? operation.name?.value ?? '' : '', hookOptions)
    return [(options: unknown) => mocks.mutation(document, options), { loading: false }]
  },
}))
vi.mock('@/shared/core/RBACGuard', () => ({
  RBACGuard: ({ children }: { children: ReactNode }) => mocks.allowed ? children : <div>Access denied</div>,
}))
vi.mock('@/shared/core/useFormatDate', () => ({ useFormatDate: () => ({ formatDate: (date: string) => date, formatTime: () => '10:00' }) }))
vi.mock('@/shared/hooks/useTableExport', () => ({ useTableExport: (options: unknown) => {
  mocks.exportOptions = options
  return { exporting: false, handleExport: mocks.export }
} }))
vi.mock('@/shared/utils/imageCompression', () => ({ compressImageToDataUrl: mocks.compress }))
vi.mock('@/ui/components/toast', () => ({ toast: mocks.toast }))
vi.mock('@/ui/components/confirm', () => ({ confirm: mocks.confirm }))

beforeEach(() => {
  vi.clearAllMocks(); mocks.allowed = true; mocks.loading = false; mocks.error = undefined
  mocks.compress.mockResolvedValue('data:image/png;base64,QUJD')
  mocks.mutation.mockImplementation(async (document: DocumentNode) => {
    const operation = document.definitions.find((item) => item.kind === 'OperationDefinition')
    const name = operation?.kind === 'OperationDefinition' ? operation.name?.value : undefined
    const field = name ? name[0].toLowerCase() + name.slice(1) : 'unknown'
    return { data: { [field]: { success: true } } }
  })
})
afterEach(cleanup)

function page() { return render(<MemoryRouter><PageEyebrowProvider value="Configuration"><ToolbarProbe><AdvertisementsPage /></ToolbarProbe></PageEyebrowProvider></MemoryRouter>) }
async function rowAction(title: string, action: 'Edit' | 'Delete') {
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${title}` }))
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
}

describe('advertisement management workflows', () => {
  test('each action toasts its own outcome once: the global notification link is told to stay quiet', () => {
    page()
    for (const name of ['CreateAdvertisement', 'UpdateAdvertisement', 'DeleteAdvertisement', 'ReorderAdvertisements']) {
      assert.deepEqual(mocks.mutationOptions.get(name), { context: { skipNotification: true } }, name)
    }
  })

  test('an image that will not load becomes a placeholder tile naming the advertisement, never a broken image (SYS-18)', () => {
    page()
    const image = screen.getByAltText('Welcome bonus')
    const tileClass = image.className
    fireEvent.error(image)
    assert.ok(screen.queryByAltText('Welcome bonus') === null)
    const placeholder = screen.getByRole('img', { name: 'Welcome bonus' })
    assert.equal(placeholder.className.includes(tileClass), true, 'the placeholder keeps the thumbnail box')
    assert.equal(placeholder.getAttribute('title'), 'Welcome bonus')
    assert.ok(screen.queryByText('Unavailable') === null)
  })

  test('the page grammar: the count in the toolbar, one strip, filters in the card head, one row menu, sentence case', async () => {
    page()
    assert.equal(screen.getByTestId('toolbar-sub').textContent, 'Configuration · 2 advertisements')
    assert.equal(screen.queryAllByRole('heading', { level: 2 }).length, 0)
    const strip = screen.getByRole('group', { name: 'Advertisement totals' })
    assert.equal(strip.querySelectorAll('svg').length, 0)
    for (const label of ['Active', 'Inactive', 'Banners', 'Promotional']) assert.ok(within(strip).getByText(label), label)
    assert.ok(within(strip).queryByText('Featured') === null)
    fireEvent.click(screen.getByRole('button', { name: /Insights/ }))
    assert.ok(within(screen.getByRole('group', { name: 'Advertisement totals: featured' })).getByText('Featured'))
    const card = screen.getByRole('region', { name: 'Advertisements' })
    within(card).getByRole('searchbox', { name: 'Search advertisements' })
    within(card).getByRole('combobox', { name: 'Device' })
    const row = screen.getByText('Welcome bonus').closest('tr') as HTMLElement
    assert.ok(within(row).getByText('Banner')); assert.ok(within(row).getByText('Both'))
    assert.ok(within(row).queryByRole('button', { name: 'Edit Welcome bonus' }) === null)
    within(row).getByRole('button', { name: 'More actions for Welcome bonus' })
    // Export and Refresh are the page's menu; Create is the one ink button
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    assert.ok(await screen.findByRole('menuitem', { name: 'Refresh' }))
    assert.ok(screen.getByRole('menuitem', { name: 'Export Excel' }))
  })

  test('keeps list/aggregate query contracts, status filtering and client filters/export', async () => {
    page()
    assert.ok(screen.getByRole('heading', { level: 1, name: 'Advertisements' }))
    assert.ok(mocks.query.mock.calls.some(([, options]) => options.variables && options.errorPolicy === 'all'))
    assert.ok(mocks.query.mock.calls.some(([, options]) => !options.variables && options.errorPolicy === 'all'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'INACTIVE' } })
    assert.ok(screen.queryByText('Welcome bonus') === null)
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: '' } })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search advertisements' }), { target: { value: 'players' } })
    assert.ok(screen.queryByText('Sports promo') === null)
    assert.ok(screen.getByText('Welcome bonus'))
    assert.equal((mocks.exportOptions as { data: unknown[] }).data.length, 1)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Export Excel' }))
    assert.equal(mocks.export.mock.calls.length, 1)
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    assert.ok(screen.getByText('Sports promo'))
  })

  test('denied users start no page queries', () => {
    mocks.allowed = false; page()
    assert.ok(screen.getByText('Access denied'))
    assert.equal(mocks.query.mock.calls.length, 0)
  })

  test('create uploads a compressed string, retains defaults and sends exact nullable input', async () => {
    page(); fireEvent.click(screen.getByRole('button', { name: 'Create advertisement' }))
    const drawer = screen.getByRole('dialog', { name: 'Create advertisement' })
    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Title' }), { target: { value: 'Deposit offer' } })
    fireEvent.change(within(drawer).getByLabelText('Upload image'), { target: { files: [new File(['image'], 'banner.png', { type: 'image/png' })] } })
    await waitFor(() => assert.equal(mocks.compress.mock.calls.length, 1))
    await waitFor(() => assert.ok(within(drawer).getByRole('button', { name: 'Open preview: Preview' })))
    fireEvent.click(within(drawer).getByRole('button', { name: 'Create' }))
    await waitFor(() => assert.equal(mocks.mutation.mock.calls.length, 1))
    assert.deepEqual(mocks.mutation.mock.calls[0][1], { variables: { input: {
      title: 'Deposit offer', subtitle: null, type: 'BANNER', url: null, order: null,
      status: 'ACTIVE', deviceType: 'BOTH', imageUrl: 'data:image/png;base64,QUJD',
    } } })
    await waitFor(() => assert.ok(screen.queryByRole('dialog', { name: 'Create advertisement' }) === null))
    assert.equal(mocks.refetch.mock.calls.length, 1)
  })

  test('edit preserves image/status and includes id while failed saves retain the drawer', async () => {
    page(); await rowAction('Sports promo', 'Edit')
    const drawer = screen.getByRole('dialog', { name: 'Edit advertisement' })
    assert.equal(within(drawer).getByRole('switch', { name: 'Status: Active' }).getAttribute('aria-checked'), 'false')
    mocks.mutation.mockResolvedValue({ data: { updateAdvertisement: { success: false, message: 'Save refused' } } })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => assert.ok(screen.getByText('Save refused')))
    assert.deepEqual(mocks.mutation.mock.calls[0][1], { variables: { input: {
      id: 'sports', title: 'Sports promo', subtitle: 'Cricket', type: 'PROMOTIONAL', url: null, order: 2,
      status: 'INACTIVE', deviceType: 'MOBILE', imageUrl: 'https://example.test/sports.png',
    } } })
    assert.equal(mocks.refetch.mock.calls.length, 0)
    assert.ok(screen.getByRole('dialog', { name: 'Edit advertisement' }))
  })

  test('toggle and confirmed delete retain mutation variables and confirmation copy', async () => {
    page()
    fireEvent.click(screen.getByRole('switch', { name: 'Active: Welcome bonus' }))
    await waitFor(() => assert.deepEqual(mocks.mutation.mock.calls[0][1], { variables: { input: { id: 'banner', status: 'INACTIVE' } } }))
    await rowAction('Welcome bonus', 'Delete')
    const options = mocks.confirm.mock.calls[0][0] as ConfirmOptions
    assert.equal(options.title, 'Delete advertisement?')
    assert.equal(options.confirmLabel, 'Yes'); assert.equal(options.cancelLabel, 'No')
    await act(async () => { await options.onConfirm?.() })
    assert.deepEqual(mocks.mutation.mock.calls[1][1], { variables: { id: 'banner' } })
  })

  test('required image/title validation blocks mutations and invalid file types never compress', async () => {
    page(); fireEvent.click(screen.getByRole('button', { name: 'Create advertisement' }))
    const drawer = screen.getByRole('dialog', { name: 'Create advertisement' })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Create' }))
    await waitFor(() => assert.ok(screen.getByText('Please enter title')))
    assert.ok(screen.getByText('Please upload an image'))
    assert.equal(mocks.mutation.mock.calls.length, 0)
    fireEvent.change(within(drawer).getByLabelText('Upload image'), { target: { files: [new File(['text'], 'file.txt', { type: 'text/plain' })] } })
    assert.equal(mocks.compress.mock.calls.length, 0)
    assert.equal(mocks.toast.mock.calls.at(-1)?.[0].message, 'You can only upload image files!')
  })
})
