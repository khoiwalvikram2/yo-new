/**
 * The top-bar wallet popovers under the module switches (owner 2026-12-10). AppConfigProvider polls the switches
 * every 60 s, so a product can go off while the panel is open: the whitelabel sharing, agent sharing and agent
 * commission rows must follow at once, with the same payload and no reload. Apollo is a stub that answers each
 * query with one fixed object, so the payload's identity never changes and only the switches can move the rows.
 */
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { act, renderHook } from '@testing-library/react'
import { useAuthStore } from '@/shared/core/authStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import type { AdminModule } from '@/shared/core/adminModules'
import { agentSession } from '@/modules/chips/chipTestKit'
import { useWhitelabelCredit } from './useWhitelabelCredit'
import { useAgentSharing } from './useAgentSharing'
import { useAgentCommission } from './useAgentCommission'

const server = vi.hoisted(() => {
  const totals = [{ domain: 'sports', totalAmount: 10 }, { domain: 'casino', totalAmount: 20 }, { domain: 'matka', totalAmount: 30 }]
  const rates = [{ domain: 'sports', rate: 1 }, { domain: 'casino', rate: 2 }, { domain: 'matka', rate: 3 }]
  const split = { allTimeTotals: totals, currentPeriodTotals: totals, currency: 'INR' }
  return {
    answers: {
      MyWhitelabelCredit: { myWhitelabelCredit: { creditLimit: 100, creditUsed: 10, creditAvailable: 90, usagePercentage: 10, isNearLimit: false } },
      MyWhitelabelSharing: { myWhitelabelSharing: { sharingRates: rates, ...split } },
      MyAgentSharing: { myAgentSharing: { sharingRates: rates, ...split } },
      MyAgentCommission: { myAgentCommission: { commissionRates: rates, ...split } },
    } as Record<string, unknown>,
  }
})

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  const nameOf = (document: unknown) =>
    (document as { definitions?: Array<{ name?: { value?: string } }> }).definitions?.[0]?.name?.value ?? ''
  return {
    ...actual,
    useQuery: (document: unknown, options?: { skip?: boolean }) => ({
      data: options?.skip ? undefined : server.answers[nameOf(document)],
      loading: false,
      error: undefined,
      refetch: () => Promise.resolve(),
    }),
    useSubscription: () => ({}),
    useApolloClient: () => ({ cache: { writeQuery: () => undefined } }),
  }
})

const off = (modules: AdminModule[]) => act(() => useModuleAccessStore.getState().setModulesOff(modules))
const domains = (rows: ReadonlyArray<{ domain: string }> | undefined) => rows?.map((row) => row.domain)

beforeEach(() => { useModuleAccessStore.getState().setModulesOff([]) })
afterEach(() => { useModuleAccessStore.getState().setModulesOff([]) })

describe('wallet popovers follow a product switched off while the panel is open', () => {
  test('whitelabel sharing', () => {
    const { result } = renderHook(() => useWhitelabelCredit())
    assert.deepEqual(domains(result.current.sharing?.rows), ['sports', 'casino', 'matka'])
    off(['casino'])
    assert.deepEqual(domains(result.current.sharing?.rows), ['sports', 'matka'], 'casino stayed after it was switched off')
    off([])
    assert.deepEqual(domains(result.current.sharing?.rows), ['sports', 'casino', 'matka'], 'casino did not come back')
  })

  test('agent sharing', () => {
    useAuthStore.setState({ agent: agentSession({ schemeType: 'SHARING' }) })
    const { result } = renderHook(() => useAgentSharing())
    assert.deepEqual(domains(result.current.sharing?.rows), ['sports', 'casino', 'matka'])
    off(['matka'])
    assert.deepEqual(domains(result.current.sharing?.rows), ['sports', 'casino'], 'matka stayed after it was switched off')
  })

  test('agent commission', () => {
    useAuthStore.setState({ agent: agentSession({ schemeType: 'COMMISSION' }) })
    const { result } = renderHook(() => useAgentCommission())
    assert.deepEqual(domains(result.current.commission?.rows), ['sports', 'casino', 'matka'])
    off(['sports'])
    assert.deepEqual(domains(result.current.commission?.rows), ['casino', 'matka'], 'sports stayed after it was switched off')
  })
})
