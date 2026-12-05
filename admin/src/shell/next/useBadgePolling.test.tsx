import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { act, renderHook } from '@testing-library/react'

const calls = vi.hoisted(() => ({ start: 0, stop: 0 }))
vi.mock('@/shared/services/badgeService', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/shared/services/badgeService')>()
  return { ...mod, badgeService: { startPolling: () => { calls.start += 1 }, stopPolling: () => { calls.stop += 1 } } }
})
vi.mock('@/shared/core/authStore', () => {
  const state = { isAgent: () => false, token: null, roles: [] as string[] }
  // uiStore subscribes to the auth store when it loads
  return { useAuthStore: Object.assign((select: (s: typeof state) => unknown) => select(state), { getState: () => state, subscribe: () => () => {} }) }
})

import { useBadgeStore } from '@/shared/services/badgeService'
import { useUIStore } from '@/shared/core/uiStore'
import { useBadgePolling } from './useBadgePolling'

afterEach(() => {
  vi.useRealTimers()
  calls.start = 0
  calls.stop = 0
})

describe('useBadgePolling', () => {
  test('a change of whitelabel or mode drops the old counts and asks again at once', () => {
    vi.useFakeTimers()
    act(() => { useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null }) })
    renderHook(() => useBadgePolling())
    act(() => { vi.advanceTimersByTime(500) })
    assert.equal(calls.start, 1)
    act(() => { useBadgeStore.getState().updateAll({ withdrawals: 4 }) })

    act(() => { useUIStore.setState({ directorMode: 'whitelabel', selectedWhitelabelId: 'demo-club' }) })
    // the counts were the other scope's: gone before the new answer, so nothing claims them
    assert.equal(useBadgeStore.getState().lastUpdated === null, true)
    assert.equal(useBadgeStore.getState().withdrawals, 0)
    assert.ok(calls.stop >= 1)
    act(() => { vi.advanceTimersByTime(500) })
    assert.equal(calls.start, 2)
  })
})
