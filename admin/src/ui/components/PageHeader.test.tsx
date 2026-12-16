import { afterEach, describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { useMemo, useState, type ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PageHeader } from './PageHeader'
import { MenuItem } from './Menu'
import { PageHeaderSlotContext, type PageHeaderSlotValue } from './pageHeaderSlot'
import styles from './PageHeader.module.css'

afterEach(cleanup)

function renderHeader(node: ReactNode) {
  return render(<MemoryRouter>{node}</MemoryRouter>)
}

describe('PageHeader', () => {
  test('renders only the page title without category or descriptive copy', () => {
    renderHeader(
      <PageHeader
        eyebrow="Finance"
        title="Deposit requests"
        sub="Requests waiting on a decision, newest first."
      />,
    )

    const headings = screen.getAllByRole('heading')
    assert.equal(headings.length, 1)
    assert.equal(headings[0]?.tagName, 'H1')
    assert.equal(headings[0]?.textContent, 'Deposit requests')
    assert.ok(screen.queryByText('Finance') === null)
    assert.ok(screen.queryByText(/Requests waiting/) === null)
  })

  test('uses an accessible icon link immediately to the left of the title', () => {
    renderHeader(
      <PageHeader
        title="Create bonus"
        back={{ to: '/bonuses', label: 'Back to bonuses' }}
      />,
    )

    const link = screen.getByRole('link', { name: 'Back to bonuses' })
    assert.equal(link.tagName, 'A')
    assert.equal(link.getAttribute('href'), '/bonuses')
    assert.equal(link.textContent, '')
    assert.equal(link.nextElementSibling, screen.getByRole('heading', { level: 1 }))
    assert.equal(link.querySelector('svg')?.getAttribute('aria-hidden'), 'true')
  })

  test('puts actions in the dedicated slot that becomes a full phone row', () => {
    const { container } = renderHeader(
      <PageHeader title="Exposure" meta={<span>In play</span>} actions={<button type="button">Refresh</button>} />,
    )

    const action = screen.getByRole('button', { name: 'Refresh' })
    const slot = action.parentElement
    assert.ok(slot?.classList.contains(styles.actions))
    assert.equal(slot?.parentElement, container.querySelector('header'))
    assert.ok(slot?.contains(screen.getByText('In play')))
    assert.equal(screen.getByRole('heading', { level: 1 }).parentElement?.textContent, 'Exposure')
    assert.ok(
      screen.getByRole('heading', { level: 1 }).compareDocumentPosition(slot as Node) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  test('accepts the shell hook null while preserving arbitrary header attributes and classes', () => {
    const { container } = renderHeader(
      <PageHeader
        eyebrow={null}
        title="Exposure"
        className="route-header"
        aria-label="Exposure page header"
      />,
    )

    const header = container.querySelector('header')
    assert.equal(header?.getAttribute('aria-label'), 'Exposure page header')
    assert.ok(header?.classList.contains('route-header'))
    assert.equal(header?.querySelector('p'), null)
  })
})

describe('PageHeader menu without a shell slot', () => {
  test('puts the menu items in a "…" menu of its own beside the actions', async () => {
    renderHeader(<PageHeader title="Withdrawals" menu={<MenuItem onSelect={() => {}}>Export</MenuItem>} />)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    assert.ok(await screen.findByRole('menuitem', { name: 'Export' }))
  })

  test('draws no "…" when there is no menu', () => {
    renderHeader(<PageHeader title="Withdrawals" actions={<button>Go</button>} />)
    assert.ok(screen.queryByRole('button', { name: 'More actions' }) === null)
  })
})

describe('PageHeader with a shell slot', () => {
  function Probe({ children }: { children: ReactNode }) {
    const [value, setValue] = useState<PageHeaderSlotValue | null>(null)
    const slot = useMemo(() => ({ set: setValue }), [])
    return (
      <MemoryRouter>
        <PageHeaderSlotContext.Provider value={slot}>
          <output data-testid="slot">{value ? `${String(value.title)}|${String(value.sub)}` : 'empty'}</output>
          <div data-testid="slot-menu">{value?.menu}</div>
          {children}
        </PageHeaderSlotContext.Provider>
      </MemoryRouter>
    )
  }

  test('hands title, sub, meta and actions to the slot and draws no heading itself', () => {
    render(<Probe><PageHeader title="Dashboard" sub="Overview" actions={<button>Go</button>} /></Probe>)
    assert.equal(screen.getByTestId('slot').textContent, 'Dashboard|Overview')
    assert.equal(screen.queryAllByRole('heading').length, 0)
    assert.equal(screen.queryByRole('button', { name: 'Go' }), null)
  })

  test('hands its menu items to the slot for the toolbar\'s "…" and draws no menu itself', () => {
    render(<Probe><PageHeader title="Withdrawals" menu={<span>Export</span>} /></Probe>)
    assert.equal(screen.getByTestId('slot-menu').textContent, 'Export')
    assert.ok(screen.queryByRole('button', { name: 'More actions' }) === null)
  })

  test('keeps the back link and clears the slot on unmount', () => {
    const view = render(<Probe><PageHeader title="Create" back={{ to: '/b', label: 'Back to b' }} /></Probe>)
    assert.ok(screen.getByRole('link', { name: 'Back to b' }))
    view.rerender(<Probe><span /></Probe>)
    assert.equal(screen.getByTestId('slot').textContent, 'empty')
  })

  function setFullscreen(el: Element | null) {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el })
    act(() => { document.dispatchEvent(new Event('fullscreenchange')) })
  }

  test('renders in place and clears the slot while a container is fullscreen, and returns to the slot after', () => {
    render(<Probe><PageHeader title="Config" actions={<button>Exit fullscreen</button>} /></Probe>)
    assert.ok(screen.queryByRole('button', { name: 'Exit fullscreen' }) === null)
    setFullscreen(document.body)
    assert.ok(screen.getByRole('button', { name: 'Exit fullscreen' }))
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'Config')
    assert.equal(screen.getByTestId('slot').textContent, 'empty')
    setFullscreen(null)
    assert.ok(screen.queryByRole('button', { name: 'Exit fullscreen' }) === null)
    assert.equal(screen.getByTestId('slot').textContent, 'Config|undefined')
  })

  test('a webkit-only fullscreen (older iPadOS Safari) also takes the head out of the toolbar', () => {
    render(<Probe><PageHeader title="Config" actions={<button>Exit fullscreen</button>} /></Probe>)
    Object.defineProperty(document, 'webkitFullscreenElement', { configurable: true, get: () => document.body })
    act(() => { document.dispatchEvent(new Event('webkitfullscreenchange')) })
    assert.ok(screen.queryByRole('button', { name: 'Exit fullscreen' }) !== null)
    Object.defineProperty(document, 'webkitFullscreenElement', { configurable: true, get: () => null })
    act(() => { document.dispatchEvent(new Event('webkitfullscreenchange')) })
    assert.ok(screen.queryByRole('button', { name: 'Exit fullscreen' }) === null)
  })

  test('whole-page fullscreen keeps the slot', () => {
    render(<Probe><PageHeader title="Config" /></Probe>)
    setFullscreen(document.documentElement)
    assert.equal(screen.getByTestId('slot').textContent, 'Config|undefined')
    setFullscreen(null)
  })
})
