import assert from 'node:assert/strict'
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PageEyebrowProvider } from '@/shell/PageEyebrowContext'
import { useAuthStore } from '@/shared/core/authStore'
import type { ConfirmOptions } from '@/ui/components/confirm'
import VIPTierDetailPage from './TierDetailPage'

const mocks = vi.hoisted(() => ({
  allowed: true, loading: false, missing: false, add: vi.fn(), update: vi.fn(), refetch: vi.fn(), membersQuery: vi.fn(), toast: vi.fn(),
  setStatus: vi.fn(), remove: vi.fn(), confirm: vi.fn(),
  members: [{ id: 'member-1', userName: 'Ravi', userEmail: 'ravi@example.test', userId: 'user-1', currentPoints: 150, nextTierId: 'gold', nextTierName: 'Gold', pointsToNextTier: 50 }],
}))
vi.mock('@/modules/vip', () => ({
  useVIPTiers: () => ({ data: { vipTiers: mocks.missing ? [] : [{ id: 'silver', name: 'Silver', level: 2, minMonthlyDeposit: 1000, color: 'silver', status: 'active', benefits: ['Priority support'], perks: [{ name: 'Weekly offer', description: 'Extra rewards' }] }] }, loading: mocks.loading }),
  useVIPMembers: (filters: unknown) => { mocks.membersQuery(filters); return { data: { vipMembers: mocks.members }, refetch: mocks.refetch } },
  useAddVIPPoints: () => [mocks.add, { loading: false }],
  useUpdateVIPMember: () => [mocks.update, { loading: false }],
  useSetVIPTierStatus: () => [mocks.setStatus],
  useDeleteVIPTier: () => [mocks.remove],
}))
vi.mock('@/ui/components/confirm', () => ({ confirm: mocks.confirm }))
vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ formatAmount: (value: number) => `INR ${value}`, convertFromWhitelabelCurrency: (value: number) => value * 2 }) }))
vi.mock('@/shared/core/RBACGuard', () => ({ RBACGuard: ({ children }: { children: ReactNode }) => mocks.allowed ? children : <div>Access denied</div> }))
vi.mock('@/ui/components/toast', () => ({ toast: mocks.toast }))
beforeEach(() => {
  vi.clearAllMocks(); mocks.allowed = true; mocks.loading = false; mocks.missing = false
  mocks.add.mockResolvedValue({}); mocks.update.mockResolvedValue({})
  useAuthStore.setState({ permissions: [] })
})
afterEach(cleanup)
function page() { return render(<MemoryRouter initialEntries={['/vip/tiers/silver']}><PageEyebrowProvider value="VIP">
  <Routes><Route path="/vip/tiers/:id" element={<VIPTierDetailPage />} /><Route path="/vip/tiers" element={<p>Tier list</p>} /></Routes>
</PageEyebrowProvider></MemoryRouter>) }
async function menuItem(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  return screen.findByRole('menuitem', { name })
}
const lastConfirm = () => mocks.confirm.mock.calls.at(-1)?.[0] as ConfirmOptions
describe('VIP tier detail', () => {
  test('preserves member scope, currency conversion, benefits/perks and edit destination', () => {
    page(); assert.deepEqual(mocks.membersQuery.mock.calls[0], [{ tierId: 'silver' }])
    assert.ok(screen.getByText('INR 2000')); assert.ok(screen.getByText('Priority support')); assert.ok(screen.getByText('Extra rewards'))
    assert.equal(screen.getByRole('link', { name: 'Edit' }).getAttribute('href'), '/vip/tiers/silver/edit')
  })
  test('points and upgrade mutations retain exact inputs and refetch on success', async () => {
    page(); fireEvent.click(screen.getByRole('button', { name: 'Add 100 points to Ravi' }))
    await waitFor(() => assert.equal(mocks.refetch.mock.calls.length, 1))
    assert.deepEqual(mocks.add.mock.calls[0][0], { variables: { input: { memberId: 'member-1', points: 100, description: 'Nudge' } } })
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade Ravi' }))
    await waitFor(() => assert.equal(mocks.refetch.mock.calls.length, 2))
    assert.deepEqual(mocks.update.mock.calls[0][0], { variables: { input: { memberId: 'member-1', tierId: 'gold' } } })
  })
  test('mutation failure stays on the page and reports the error without refetching', async () => {
    mocks.add.mockRejectedValue(new Error('Points refused')); page()
    fireEvent.click(screen.getByRole('button', { name: 'Add 100 points to Ravi' }))
    await waitFor(() => assert.equal(mocks.toast.mock.calls[0][0].message, 'Points refused'))
    assert.equal(mocks.refetch.mock.calls.length, 0)
  })
  test('one strip of the tier figures, and an Upgrade that is not an ink button', () => {
    page()
    const strip = screen.getByRole('group', { name: 'Tier summary' })
    for (const text of ['Minimum monthly deposit', 'INR 2000', 'Total members', '1', 'Tier color', 'SILVER']) {
      assert.ok(within(strip).getByText(text), text)
    }
    assert.ok(![...screen.getByRole('button', { name: 'Upgrade Ravi' }).classList].some((cls) => cls.includes('_primary_')))
    assert.ok(screen.getByRole('heading', { name: 'Members in this tier' }))
  })
  test('offers Deactivate and Delete in the header menu only with vip.tiers update and delete (MAR-11)', async () => {
    const a = page()
    assert.equal(screen.queryByRole('button', { name: 'More actions' }), null, 'no menu without a change to offer')
    a.unmount()

    useAuthStore.setState({ permissions: [{ domain: 'vip.tiers', actions: ['view', 'update', 'delete'] }] })
    mocks.setStatus.mockResolvedValue({ data: { setVIPTierStatus: { success: true, message: 'VIP tier status set to inactive' } } })
    page(); fireEvent.click(await menuItem('Deactivate'))
    assert.equal(lastConfirm().title, 'Deactivate Silver?')
    await lastConfirm().onConfirm?.()
    assert.deepEqual(mocks.setStatus.mock.calls[0][0], { variables: { id: 'silver', status: 'inactive' }, context: { skipNotification: true } })
    assert.deepEqual(mocks.toast.mock.calls.map((call) => call[0]), [{ message: 'Silver deactivated', tone: 'ok' }])
  })
  test('a deleted tier leaves its detail page for the list', async () => {
    useAuthStore.setState({ permissions: [{ domain: 'vip.tiers', actions: ['view', 'delete'] }] })
    mocks.remove.mockResolvedValue({ data: { deleteVIPTier: { success: true, message: 'VIP tier deleted successfully' } } })
    page()
    const remove = await menuItem('Delete')
    assert.equal(screen.queryByRole('menuitem', { name: 'Deactivate' }), null, 'no status change without update')
    fireEvent.click(remove)
    await act(async () => { await lastConfirm().onConfirm?.() })
    assert.ok(await screen.findByText('Tier list'))
  })
  test('guard, loading and missing-tier states remain accessible', () => {
    mocks.allowed = false; const a = page(); assert.ok(screen.getByText('Access denied')); assert.equal(mocks.membersQuery.mock.calls.length, 0); a.unmount()
    mocks.allowed = true; mocks.loading = true; const b = page(); assert.ok(screen.getByText('Loading VIP tier')); b.unmount()
    mocks.loading = false; mocks.missing = true; page(); assert.ok(screen.getByText('VIP Tier not found'))
  })
})
