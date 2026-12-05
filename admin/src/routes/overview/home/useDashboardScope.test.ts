/** The dashboard's scope label says whose figures the server sent: all whitelabels only for a super admin in core
 *  mode; anyone else, a director included, gets their own whitelabel's. */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { renderHook } from '@testing-library/react'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { useDashboardScope } from './useDashboardScope'

vi.mock('@/shared/core/useWhitelabels', () => ({
  useWhitelabels: () => ({ whitelabels: [{ id: 'rose', name: 'rosebet.club' }, { id: 'demo-club', name: 'Demo Club' }] }),
  useCurrentWhitelabel: () => ({ whitelabel: { id: 'demo-club', name: 'Demo Club' } }),
}))

afterEach(() => {
  useAuthStore.setState({ roles: [] } as never)
  useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
})

const scopeFor = (roles: string[], directorMode: 'core' | 'whitelabel', selectedWhitelabelId: string | null = null) => {
  useAuthStore.setState({ roles } as never)
  useUIStore.setState({ directorMode, selectedWhitelabelId })
  return renderHook(() => useDashboardScope()).result.current
}

describe('useDashboardScope', () => {
  test('a super admin in core mode looks at all whitelabels', () => {
    assert.deepEqual(scopeFor(['Super Admin'], 'core'), { scope: 'All whitelabels', platformWide: true })
  })

  test('a super admin in whitelabel mode looks at the whitelabel picked', () => {
    assert.deepEqual(scopeFor(['Super Admin'], 'whitelabel', 'rose'), { scope: 'rosebet.club', platformWide: false })
  })

  test('a director gets its own whitelabel, whatever mode the store holds', () => {
    assert.deepEqual(scopeFor(['Director Admin'], 'core'), { scope: 'Demo Club', platformWide: false })
    assert.deepEqual(scopeFor(['Director Admin'], 'whitelabel', 'rose'), { scope: 'Demo Club', platformWide: false })
  })
})
