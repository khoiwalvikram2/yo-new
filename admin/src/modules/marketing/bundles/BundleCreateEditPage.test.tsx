/**
 * The bundle editor under the modules switched off for the whitelabel (owner 2026-12-10): a product that is off is no
 * domain choice, a new bundle starts on a product still on, the chosen product going off while the page is open falls
 * back to one still on, and a stored bundle of a product that is off is not opened. The games picker is a stub that
 * names the domain it was given; its own suite covers it.
 */
import assert from 'node:assert/strict'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { PageEyebrowProvider } from '@/shell/PageEyebrowContext'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import type { AdminModule } from '@/shared/core/adminModules'
import BundleCreateEditPage from './BundleCreateEditPage'

const mocks = vi.hoisted(() => ({
  record: null as null | { id: string; name: string; description: string | null; domain: string; gameIds: string[]; gameWeights: null; gameCount: number },
}))

vi.mock('@apollo/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('@apollo/client')>(),
  useQuery: (_document: unknown, options: { skip?: boolean }) => ({
    data: options.skip ? undefined : { casinoGameBundle: mocks.record }, loading: false, error: undefined, refetch: vi.fn(),
  }),
  useMutation: () => [vi.fn(), { loading: false }],
}))
vi.mock('@/shared/core/RBACGuard', () => ({ RBACGuard: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/ui/components/toast', () => ({ toast: vi.fn() }))
vi.mock('./components/BundleGamesSelector', () => ({
  BundleGamesSelector: ({ domain }: { domain: string }) => <output aria-label="Games of">{domain}</output>,
}))

const off = (...modules: AdminModule[]) => useModuleAccessStore.getState().setModulesOff(modules)

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PageEyebrowProvider value="Bonuses">
        <Routes>
          <Route path="/bonuses/bundles/new" element={<BundleCreateEditPage />} />
          <Route path="/bonuses/bundles/:id/edit" element={<BundleCreateEditPage />} />
        </Routes>
      </PageEyebrowProvider>
    </MemoryRouter>,
  )
}

const domains = () => within(screen.getByRole('group', { name: 'Bundle domain' })).getAllByRole('button')
const chosen = () => domains().find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent
const picker = () => screen.getByRole('status', { name: 'Games of' }).textContent

beforeEach(() => { mocks.record = null })
afterEach(() => { cleanup(); off() })

describe('the bundle editor follows the modules switched off', () => {
  test('a product that is off is no domain choice', () => {
    off('matka'); open('/bonuses/bundles/new')
    assert.deepEqual(domains().map((button) => button.textContent), ['Casino', 'Sports'])
  })

  test('casino off: a new bundle starts on the first product still on', () => {
    off('casino'); open('/bonuses/bundles/new')
    assert.deepEqual(domains().map((button) => button.textContent), ['Sports', 'Matka'])
    assert.equal(chosen(), 'Sports')
    assert.equal(picker(), 'sports')
  })

  test('the chosen product switched off while the page is open falls back to one still on', () => {
    open('/bonuses/bundles/new')
    fireEvent.click(within(screen.getByRole('group', { name: 'Bundle domain' })).getByRole('button', { name: 'Matka' }))
    assert.equal(picker(), 'matka')
    act(() => off('matka'))
    assert.deepEqual(domains().map((button) => button.textContent), ['Casino', 'Sports'])
    assert.equal(chosen(), 'Casino')
    assert.equal(picker(), 'casino')
  })

  test('a stored bundle of a product that is off is not opened', () => {
    mocks.record = { id: 'b1', name: 'Old casino bundle', description: null, domain: 'casino', gameIds: ['1'], gameWeights: null, gameCount: 1 }
    off('casino'); open('/bonuses/bundles/b1/edit')
    assert.equal(screen.queryByRole('textbox', { name: /Bundle Name/ }) === null, true, 'the editor opened')
    assert.equal(screen.queryByRole('status', { name: 'Games of' }) === null, true, 'the games picker opened')
    assert.ok(screen.getByText('This bundle is not available'))
  })

  test('the same bundle opens while its product is on', () => {
    mocks.record = { id: 'b1', name: 'Old casino bundle', description: null, domain: 'casino', gameIds: ['1'], gameWeights: null, gameCount: 1 }
    off('matka'); open('/bonuses/bundles/b1/edit')
    assert.equal((screen.getByRole('textbox', { name: /Bundle Name/ }) as HTMLInputElement).value, 'Old casino bundle')
    assert.equal(picker(), 'casino')
  })

  test('every product off: the page says so', () => {
    off('sports', 'casino', 'matka'); open('/bonuses/bundles/new')
    assert.ok(screen.getByText('No betting product is on'))
    assert.equal(screen.queryByRole('group', { name: 'Bundle domain' }) === null, true)
  })
})
