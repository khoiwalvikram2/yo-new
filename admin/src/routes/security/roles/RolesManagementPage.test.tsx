import assert from 'node:assert/strict'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApolloLink, from } from '@apollo/client'
import { MockedProvider, MockLink, type MockedResponse } from '@apollo/client/testing'
import { GraphQLError } from 'graphql'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, test, vi } from 'vitest'
import { DELETE_RBAC_ROLE_MUTATION, ROLES_QUERY } from '@/lib/graphql/roles'
import { useAuthStore } from '@/shared/core/authStore'
import { PageEyebrowProvider } from '@/shell/PageEyebrowContext'
import { ToolbarProbe } from '../../settlement/ToolbarProbe'
import RolesManagementPage from './RolesManagementPage'
import type { GraphQLRole } from './types'

interface ConfirmOptions {
  title: ReactNode
  description?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: string
  onConfirm?: () => void | Promise<void>
}

interface ExportOptions {
  data: GraphQLRole[]
  filename: string
  sheetName: string
  title: string
  columns: Array<{ header: string }>
}

const feedback = vi.hoisted(() => ({
  confirm: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))
const exporter = vi.hoisted(() => ({
  options: null as ExportOptions | null,
  handleExport: vi.fn(),
}))

vi.mock('@/ui/components/confirm', () => ({ confirm: feedback.confirm }))
vi.mock('@/shared/services/notification', () => ({
  notify: { success: feedback.success, error: feedback.error },
}))
vi.mock('@/shared/hooks/useTableExport', () => ({
  useTableExport: (options: ExportOptions) => {
    exporter.options = options
    return { exporting: false, handleExport: exporter.handleExport }
  },
}))
vi.mock('@/shared/core/useFormatDate', () => ({
  useFormatDate: () => ({
    formatDate: (value: string, pattern?: string) => `${pattern ?? 'date'}:${value.slice(0, 10)}`,
    formatTime: (value: string, pattern?: string) => `${pattern ?? 'time'}:${value.slice(11, 16)}`,
  }),
}))

function role(id: string, overrides: Partial<GraphQLRole> = {}): GraphQLRole {
  return {
    id,
    name: `Role ${id}`,
    tenant: null,
    permissions: [{ domain: 'users', actions: ['read'] }],
    updatedAt: '2026-09-22T10:15:00.000Z',
    ...overrides,
  }
}

const OPERATIONS = role('operations', {
  name: 'Operations Admin',
  permissions: [
    { domain: 'users', actions: ['read', 'write', 'delete'] },
    { domain: 'payments', actions: ['read', 'approve'] },
  ],
})
const AUDITOR = role('auditor', {
  name: 'Risk Auditor',
  permissions: [{ domain: 'audit', actions: ['read', 'export'] }],
})
const EMPTY = role('empty', { name: 'Empty Role', permissions: [], updatedAt: 'not-a-date' })

interface Server {
  roles: GraphQLRole[]
  queryCalls: number
  failQueries: number
  mutations: Array<Record<string, unknown>>
  deleteReply: { success: boolean; message: string } | Error
  /** Each operation sent, with whether it told the global notification link to stay quiet. */
  sent: Array<{ name: string; skipNotification: boolean }>
}

let server: Server

function rolesMock(): MockedResponse {
  return {
    request: { query: ROLES_QUERY },
    maxUsageCount: Number.POSITIVE_INFINITY,
    result: () => {
      server.queryCalls += 1
      if (server.failQueries > 0) {
        server.failQueries -= 1
        return { errors: [new GraphQLError('Roles service unavailable')] }
      }
      return { data: { roles: server.roles } }
    },
  }
}

function deleteMock(): MockedResponse {
  return {
    request: { query: DELETE_RBAC_ROLE_MUTATION },
    variableMatcher: () => true,
    maxUsageCount: Number.POSITIVE_INFINITY,
    result: (variables: Record<string, unknown>) => {
      server.mutations.push(JSON.parse(JSON.stringify(variables)) as Record<string, unknown>)
      if (server.deleteReply instanceof Error) {
        return { errors: [new GraphQLError(server.deleteReply.message)] }
      }
      return {
        data: {
          deleteRBACRole: {
            ...server.deleteReply,
            role: { id: String(variables.id), name: 'deleted' },
          },
        },
      }
    },
  }
}

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}</output>
}

function recordSent() {
  return new ApolloLink((operation, forward) => {
    server.sent.push({ name: operation.operationName, skipNotification: operation.getContext().skipNotification === true })
    return forward(operation)
  })
}

function renderPage() {
  return render(
    <MockedProvider link={from([recordSent(), new MockLink([rolesMock(), deleteMock()])])}>
      <MemoryRouter initialEntries={['/security/roles']}>
        <PageEyebrowProvider value="Security">
          <ToolbarProbe>
            <Routes>
              <Route path="/security/roles" element={<RolesManagementPage />} />
              <Route path="*" element={<LocationProbe />} />
            </Routes>
          </ToolbarProbe>
        </PageEyebrowProvider>
      </MemoryRouter>
    </MockedProvider>,
  )
}

async function renderLoaded() {
  const view = renderPage()
  await screen.findByText('Operations Admin')
  await waitFor(() => assert.ok(screen.queryByText('Loading Roles') === null, 'roles loaded'))
  return view
}

function allow(actions: string[]) {
  useAuthStore.setState({
    user: { id: 'admin-1', name: 'Admin' },
    agent: undefined,
    permissions: [{ domain: 'roles', actions }],
  })
}

function rowOf(name: string): HTMLElement {
  const cell = screen.getAllByText(name).find((candidate) => candidate.closest('tbody tr'))
  const tableRow = cell?.closest('tr')
  assert.ok(tableRow, `Expected a row for ${name}`)
  return tableRow as HTMLElement
}

function bodyRowNames(): string[] {
  return within(screen.getByRole('table', { name: 'Roles' }))
    .getAllByRole('row')
    .slice(1)
    .map((tableRow) => within(tableRow).getAllByRole('cell')[0]?.textContent ?? '')
}

/** The page grammar: the toolbar's second line carries the count. */
function toolbarSub(): string {
  return screen.getByTestId('toolbar-sub').textContent ?? ''
}

/** A row's actions sit in its one "…" menu. */
function rowMenu(name: string) {
  fireEvent.click(within(rowOf(name)).getByRole('button', { name: `More actions for ${name}` }))
  return within(screen.getByRole('menu'))
}

function pageMenuItem(name: string): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  return screen.getByRole('menuitem', { name })
}

function confirmAt(index: number): ConfirmOptions {
  const options = feedback.confirm.mock.calls[index]?.[0] as ConfirmOptions | undefined
  assert.ok(options, `Expected confirmation ${index + 1}`)
  return options
}

beforeEach(() => {
  server = {
    roles: [OPERATIONS, AUDITOR, EMPTY],
    queryCalls: 0,
    failQueries: 0,
    mutations: [],
    deleteReply: { success: true, message: 'Role removed' },
    sent: [],
  }
  allow(['read', 'write', 'delete'])
  feedback.confirm.mockReset()
  feedback.confirm.mockResolvedValue(false)
  feedback.success.mockReset()
  feedback.error.mockReset()
  exporter.options = null
  exporter.handleExport.mockReset()
})

describe('RolesManagementPage', () => {
  test('renders the kit page, statistics, legacy cells and the export', async () => {
    await renderLoaded()

    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'Roles & permissions')
    assert.ok(screen.queryByText('Manage roles and permissions for admin users') === null)
    assert.equal(toolbarSub(), 'Security · 3 roles')
    assert.ok(screen.queryByRole('heading', { level: 2, name: 'Roles list' }) === null, 'the one table card repeats no title')

    const stats = screen.getByRole('group', { name: 'Role statistics' })
    assert.equal(stats.querySelectorAll('svg').length, 0, 'the strip has no icons')
    for (const value of ['Total roles', 'Total permissions', 'Domains', 'Active rate', '100%']) {
      assert.ok(within(stats).getAllByText(value).length > 0, value)
    }

    const operations = rowOf('Operations Admin')
    for (const value of ['5 permissions', 'users', 'payments', 'MMM dd, yyyy:2026-09-22', 'HH:mm:10:15']) {
      assert.ok(within(operations).getAllByText(value).length > 0, value)
    }
    const empty = rowOf('Empty Role')
    assert.ok((empty.textContent ?? '').includes('—'))

    assert.equal(exporter.options?.filename, 'Roles')
    assert.equal(exporter.options?.sheetName, 'Roles')
    assert.equal(exporter.options?.title, 'Roles — 3 role(s)')
    assert.equal(exporter.options?.data.length, 3)
    assert.ok(screen.queryByRole('button', { name: 'Export Excel' }) === null, 'Export sits in the toolbar menu')
    assert.ok(screen.queryByRole('button', { name: 'Refresh' }) === null, 'Refresh sits in the toolbar menu')
    fireEvent.click(pageMenuItem('Export Excel'))
    assert.equal(exporter.handleExport.mock.calls.length, 1)
  })

  test('shows the explicit denial and starts no roles query without read permission', async () => {
    allow([])
    renderPage()

    assert.ok(screen.getByRole('heading', { level: 1, name: 'Roles & permissions' }))
    assert.ok(screen.getByText('Access denied'))
    assert.ok(screen.getByText("You don't have permission to view roles. Please contact your administrator."))
    assert.ok(screen.getByText('roles:read'))
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.equal(server.queryCalls, 0)
  })

  /* Owner 2026-12-17: an option the caller may not use is not shown. Edit used to show to a read-only caller and
     led to a denial; Create showed to anyone holding update. */
  test('a read-only caller sees View permissions only: no create, edit or delete', async () => {
    allow(['read'])
    await renderLoaded()

    assert.ok(screen.queryByRole('button', { name: 'Create role' }) === null)
    const row = rowOf('Operations Admin')
    assert.equal(within(row).getAllByRole('button').length, 1, 'one row icon: the menu')
    const menu = rowMenu('Operations Admin')
    assert.ok(menu.getByRole('menuitem', { name: 'View permissions' }))
    assert.ok(menu.queryByRole('menuitem', { name: 'Edit role' }) === null)
    assert.ok(menu.queryByRole('menuitem', { name: 'Delete role' }) === null)
  })

  test('update without create: Edit role shows, Create role does not', async () => {
    useAuthStore.setState({ permissions: [{ domain: 'security.roles', actions: ['view', 'update'] }] })
    await renderLoaded()

    assert.ok(screen.queryByRole('button', { name: 'Create role' }) === null)
    const menu = rowMenu('Operations Admin')
    assert.ok(menu.getByRole('menuitem', { name: 'Edit role' }))
    assert.ok(menu.queryByRole('menuitem', { name: 'Delete role' }) === null)
  })

  test('create without update: Create role shows, Edit role does not', async () => {
    useAuthStore.setState({ permissions: [{ domain: 'security.roles', actions: ['view', 'create'] }] })
    await renderLoaded()

    assert.ok(screen.getByRole('button', { name: 'Create role' }))
    const menu = rowMenu('Operations Admin')
    assert.ok(menu.getByRole('menuitem', { name: 'View permissions' }))
    assert.ok(menu.queryByRole('menuitem', { name: 'Edit role' }) === null)
  })

  test('searches client-side, clears with focus restored and opens the permission dialog', async () => {
    await renderLoaded()
    const search = screen.getByRole('searchbox', { name: 'Search roles' }) as HTMLInputElement

    fireEvent.change(search, { target: { value: 'export' } })
    await waitFor(() => assert.deepEqual(bodyRowNames(), ['Risk Auditor']))
    assert.equal(server.queryCalls, 1)
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    assert.equal(search.value, '')
    assert.ok(document.activeElement === search)
    await waitFor(() => assert.equal(bodyRowNames().length, 3))

    fireEvent.click(rowMenu('Operations Admin').getByRole('menuitem', { name: 'View permissions' }))
    const dialog = await screen.findByRole('dialog', { name: 'Permissions' })
    assert.ok(within(dialog).getByText('Operations Admin'))
    assert.ok(within(dialog).getByText('Perms:').parentElement?.textContent?.includes('5'))
    assert.ok(within(dialog).getByText('payments'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'dialog closed'))
  })

  /* N001: the card's count and the export covered only the page on screen. With 15 roles the card said "10 roles"
     and "Roles — 10 role(s)" held 10, silently leaving 5 out. Both now cover every role the search matched. */
  test('paginates locally, clamps a filtered page, and counts and exports every matching role', async () => {
    server.roles = Array.from({ length: 23 }, (_, index) => role(String(index + 1)))
    renderPage()
    await screen.findByText('Role 1')
    assert.equal(bodyRowNames().length, 10)
    assert.equal(toolbarSub(), 'Security · 23 roles', 'the count covers every role, not the 10 on this page')
    assert.equal(exporter.options?.data.length, 23)
    assert.equal(exporter.options?.title, 'Roles — 23 role(s)')

    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    await waitFor(() => assert.deepEqual(bodyRowNames(), ['Role 21', 'Role 22', 'Role 23']))
    assert.equal(toolbarSub(), 'Security · 23 roles')
    assert.deepEqual(exporter.options?.data.map((r) => r.name), server.roles.map((r) => r.name), 'the export holds every role, in list order')

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search roles' }), { target: { value: 'Role 1' } })
    await waitFor(() => assert.deepEqual(bodyRowNames(), ['Role 19']))
    assert.equal(screen.getByRole('button', { name: 'Page 2' }).getAttribute('aria-current'), 'page')
    // A search narrows both to what it matched (Role 1 and Role 10-19), whatever page is shown.
    assert.equal(toolbarSub(), 'Security · 11 roles')
    assert.equal(exporter.options?.data.length, 11)
    assert.equal(exporter.options?.title, 'Roles — 11 role(s)')

    fireEvent.change(screen.getByRole('combobox', { name: 'Rows per page:' }), { target: { value: '20' } })
    await waitFor(() => assert.equal(bodyRowNames().length, 11))
    assert.equal(screen.getByRole('button', { name: 'Page 1' }).getAttribute('aria-current'), 'page')
  })

  test('navigates to create and edit with the unchanged paths', async () => {
    const first = await renderLoaded()
    fireEvent.click(rowMenu('Risk Auditor').getByRole('menuitem', { name: 'Edit role' }))
    assert.equal(screen.getByTestId('location').textContent, '/security/roles/auditor/edit')
    first.unmount()

    renderPage()
    await screen.findByText('Operations Admin')
    fireEvent.click(screen.getByRole('button', { name: 'Create role' }))
    assert.equal(screen.getByTestId('location').textContent, '/security/roles/new')
  })

  test('shows and dismisses the query error without removing the page', async () => {
    server.failQueries = 1
    renderPage()

    await screen.findByText('Error loading data')
    assert.ok(screen.getByText('Roles service unavailable'))
    assert.ok(screen.getByRole('heading', { level: 1, name: 'Roles & permissions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    assert.ok(screen.queryByText('Error loading data') === null)
  })

  test('keeps both destructive confirmations, exact mutation variables, toast and refetch', async () => {
    await renderLoaded()
    const queriesBefore = server.queryCalls
    fireEvent.click(rowMenu('Operations Admin').getByRole('menuitem', { name: 'Delete role' }))

    const rowConfirm = confirmAt(0)
    assert.equal(rowConfirm.title, 'Delete role')
    assert.equal(rowConfirm.confirmLabel, 'Delete')
    assert.equal(rowConfirm.cancelLabel, 'Cancel')
    assert.equal(rowConfirm.tone, 'danger')
    assert.match(renderToStaticMarkup(<>{rowConfirm.description}</>), /Are you sure you want to delete.*Operations Admin/)

    await act(async () => {
      await rowConfirm.onConfirm?.()
    })
    const finalConfirm = confirmAt(1)
    assert.equal(finalConfirm.confirmLabel, 'Yes, Delete')
    assert.match(renderToStaticMarkup(<>{finalConfirm.description}</>), /Users with this role will lose/)

    await act(async () => {
      await finalConfirm.onConfirm?.()
    })
    await waitFor(() => assert.deepEqual(server.mutations, [{ id: 'operations' }]))
    await waitFor(() => assert.deepEqual(feedback.success.mock.calls.at(-1), ['Role removed']))
    const deletes = server.sent.filter((op) => op.name === 'DeleteRBACRole')
    assert.ok(deletes.length > 0 && deletes.every((op) => op.skipNotification), 'the delete let the global link toast it a second time')
    await waitFor(() => assert.ok(server.queryCalls > queriesBefore, 'roles refetched'))
  })

  test('reports a refused deletion and leaves an empty result without a pager', async () => {
    server.roles = []
    server.deleteReply = { success: false, message: 'System role cannot be deleted' }
    const emptyView = renderPage()
    await screen.findByText('No roles found')
    assert.ok(screen.queryByRole('navigation', { name: 'Pagination' }) === null)
    assert.equal(pageMenuItem('Export Excel').hasAttribute('disabled'), true)
    emptyView.unmount()

    server.roles = [OPERATIONS]
    const view = renderPage()
    await screen.findByText('Operations Admin')
    fireEvent.click(rowMenu('Operations Admin').getByRole('menuitem', { name: 'Delete role' }))
    await act(async () => {
      await (feedback.confirm.mock.calls.at(-1)?.[0] as ConfirmOptions).onConfirm?.()
    })
    await act(async () => {
      await (feedback.confirm.mock.calls.at(-1)?.[0] as ConfirmOptions).onConfirm?.()
    })
    await waitFor(() => assert.deepEqual(feedback.error.mock.calls.at(-1), ['System role cannot be deleted']))
    view.unmount()
  })
})
