import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'

const query = vi.fn()
vi.mock('@/shared/core/api', () => ({ apolloClient: { query: (...a: unknown[]) => query(...a) } }))
vi.mock('@/shared/core/authStore', () => ({
  useAuthStore: { getState: () => ({ _hasHydrated: true, permissions: [{ domain: 'payments.deposits', actions: ['view'] }] }) },
}))
vi.mock('@/shared/core/nestedPermissionMapping', () => ({ hasPermissionWithNested: (_p: unknown, d: string) => d === 'payments.deposits' }))

import { badgeService, useBadgeStore } from './badgeService'

afterEach(() => {
  badgeService.stopPolling()
  useBadgeStore.getState().reset()
  query.mockReset()
})

describe('badgeService', () => {
  test('an answer that arrives after polling stopped is dropped, not shown to the next sign-in', async () => {
    let answer: (v: unknown) => void = () => {}
    query.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    const pending = badgeService.refresh()
    badgeService.stopPolling()
    useBadgeStore.getState().reset()
    answer({ data: { adminDepositRequests: { total: 9 } } })
    await pending
    assert.equal(useBadgeStore.getState().deposits, 0)
    assert.equal(useBadgeStore.getState().lastUpdated, null)
  })

  test('an answer while polling runs is kept', async () => {
    query.mockResolvedValue({ data: { adminDepositRequests: { total: 3 } } })
    await badgeService.refresh()
    assert.equal(useBadgeStore.getState().deposits, 3)
  })
})
