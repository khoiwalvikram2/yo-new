import { afterEach, describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { useMemo, useState, type ReactNode } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AccountListHeader } from './AccountList'
import { PageHeaderSlotContext, type PageHeaderSlotValue } from '@/ui/components/pageHeaderSlot'

afterEach(cleanup)

describe('AccountListHeader', () => {
  test('draws one h1 with its actions when there is no shell slot', () => {
    render(<MemoryRouter><AccountListHeader title="Players" actions={<button>Add</button>} /></MemoryRouter>)
    assert.equal(screen.getAllByRole('heading', { level: 1 }).length, 1)
    assert.ok(screen.getByRole('button', { name: 'Add' }))
  })

  test('hands title and actions to the toolbar slot and draws no h1', () => {
    function Probe({ children }: { children: ReactNode }) {
      const [v, setV] = useState<PageHeaderSlotValue | null>(null)
      const slot = useMemo(() => ({ set: setV }), [])
      return <MemoryRouter><PageHeaderSlotContext.Provider value={slot}>
        <output data-testid="slot">{v ? String(v.title) : 'empty'}</output>
        {children}
      </PageHeaderSlotContext.Provider></MemoryRouter>
    }
    render(<Probe><AccountListHeader title="Agents" actions={<button>Add</button>} /></Probe>)
    assert.equal(screen.getByTestId('slot').textContent, 'Agents')
    assert.equal(screen.queryAllByRole('heading', { level: 1 }).length, 0)
  })
})
