import { useRef, useState } from 'react'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, test } from 'vitest'
import { Button } from './Button'
import { Drawer, type DrawerSize } from './Drawer'
import { Menu, MenuItem } from './Menu'
import { Popover } from './Popover'
import { Select } from './Select'
import { PHONE_MAX } from './usePhonePresentation'

const realMatchMedia = window.matchMedia

/** Stubs the media query usePhonePresentation reads, so the next render is (or is not) a phone. */
function mockPhone(on: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: on && query === `(max-width: ${PHONE_MAX}px)`,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: realMatchMedia })
})

const GRABBER = 'Make the panel taller or shorter'

function DrawerHarness({ size = 'md' }: { size?: DrawerSize }) {
  const [open, setOpen] = useState(true)
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      title="Deposit request"
      sub="Player and payment details"
      size={size}
      footer={<Button>Approve</Button>}
    >
      <p>UTR 88341011</p>
    </Drawer>
  )
}

describe('Drawer', () => {
  test('uses Dialog semantics with subtitle, body, footer and controlled close', async () => {
    render(<DrawerHarness />)
    const drawer = await screen.findByRole('dialog', { name: 'Deposit request' })
    assert.ok(screen.getByText('Player and payment details'))
    assert.ok(screen.getByText('UTR 88341011'))
    assert.ok(screen.getByRole('button', { name: 'Approve' }))
    assert.ok([...drawer.classList].some((name) => name.includes('_drawer_')))

    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
  })

  test('is square on all four corners: the surface, head, body and foot opt out of the 5px radius policy', async () => {
    render(<DrawerHarness />)
    const drawer = await screen.findByRole('dialog', { name: 'Deposit request' })
    assert.equal(drawer.getAttribute('data-ui-radius'), 'square')
    // The overlay clips its content, and the drawer's right corners are its corners.
    assert.equal(drawer.parentElement?.getAttribute('data-ui-radius'), 'square')
    assert.deepEqual([...drawer.children].map((part) => [part.tagName, part.getAttribute('data-ui-radius')]),
      [['HEADER', 'square'], ['DIV', 'square'], ['FOOTER', 'square']])
  })

  test.each<DrawerSize>(['sm', 'md', 'lg'])('applies its %s edge width', async (size) => {
    render(<DrawerHarness size={size} />)
    const drawer = await screen.findByRole('dialog', { name: 'Deposit request' })
    assert.ok([...drawer.classList].some((name) => name.includes(`_${size}_`)))
  })

  test('keeps nested Popover and Menu interactions inside the modal stack', async () => {
    function NestedDrawerHarness() {
      const [open, setOpen] = useState(false)
      const triggerRef = useRef<HTMLButtonElement>(null)
      return (
        <div data-theme="light">
          <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
            Open nested request
          </button>
          <Drawer
            open={open}
            onOpenChange={setOpen}
            title="Nested request"
            themeFrom={triggerRef}
          >
            <Popover
              label="Drawer filters"
              trigger={<Button>Open filters</Button>}
            >
              <button type="button">Apply nested filter</button>
            </Popover>
            <Menu trigger={<Button>Open actions</Button>}>
              <MenuItem>Retry request</MenuItem>
            </Menu>
          </Drawer>
        </div>
      )
    }

    render(<NestedDrawerHarness />)
    const opener = screen.getByRole('button', { name: 'Open nested request' })
    opener.focus()
    fireEvent.click(opener)
    const drawer = await screen.findByRole('dialog', { name: 'Nested request' })
    await waitFor(() => assert.equal(document.body.style.overflow, 'hidden'))

    fireEvent.click(screen.getByRole('button', { name: 'Open filters' }))
    const popover = await screen.findByRole('dialog', { name: 'Drawer filters' })
    assert.equal(popover.dataset.theme, 'light')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Apply nested filter' }), { key: 'Escape' })
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Drawer filters' }), null))
    assert.ok(screen.getByRole('dialog', { name: 'Nested request' }))

    fireEvent.click(screen.getByRole('button', { name: 'Open actions' }))
    const menu = await screen.findByRole('menu')
    assert.equal(menu.dataset.theme, 'light')
    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => assert.equal(screen.queryByRole('menu'), null))
    assert.ok(screen.getByRole('dialog', { name: 'Nested request' }))
    assert.equal(document.body.style.overflow, 'hidden')

    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Nested request' }), null))
    await waitFor(() => assert.equal(document.body.style.overflow, ''))
    await waitFor(() => assert.ok(document.activeElement === opener))
    assert.ok(!drawer.isConnected)
  })
  test('on a phone the drawer is a sheet with a grabber', async () => {
    mockPhone(true)
    render(<DrawerHarness />)
    await screen.findByRole('dialog', { name: 'Deposit request' })
    assert.ok(screen.getByRole('button', { name: GRABBER }))
  })

  test('wider than a phone there is no grabber', async () => {
    mockPhone(false)
    render(<DrawerHarness />)
    await screen.findByRole('dialog', { name: 'Deposit request' })
    assert.equal(screen.queryByRole('button', { name: GRABBER }), null)
  })

  test('the grabber switches between medium and tall', async () => {
    mockPhone(true)
    render(<DrawerHarness />)
    const drawer = await screen.findByRole('dialog', { name: 'Deposit request' })
    const grabber = screen.getByRole('button', { name: GRABBER })
    const isTall = () => [...drawer.classList].some((name) => name.includes('_tall_'))
    assert.equal(isTall(), false)
    assert.equal(grabber.getAttribute('aria-pressed'), 'false')

    fireEvent.click(grabber)
    assert.equal(isTall(), true)
    assert.equal(grabber.getAttribute('aria-pressed'), 'true')

    fireEvent.click(grabber)
    assert.equal(isTall(), false)
  })

  test('a drawer that was made tall opens medium again', async () => {
    mockPhone(true)
    function Reopen() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Reopen</button>
          <Drawer open={open} onOpenChange={setOpen} title="Deposit request">
            <p>UTR</p>
          </Drawer>
        </>
      )
    }
    render(<Reopen />)
    fireEvent.click(await screen.findByRole('button', { name: GRABBER }))
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }))
    const drawer = await screen.findByRole('dialog', { name: 'Deposit request' })
    assert.equal([...drawer.classList].some((name) => name.includes('_tall_')), false)
  })

  test('a select inside the phone drawer closes with Done and gives focus back to the field', async () => {
    mockPhone(true)
    function DrawerWithSelect() {
      const [open, setOpen] = useState(true)
      return (
        <Drawer open={open} onOpenChange={setOpen} title="Deposit request">
          <Select
            label="Processing time"
            options={[{ value: 'instant', label: 'Instant' }, { value: 'day', label: 'Same day' }]}
            value="instant"
            onChange={() => {}}
          />
        </Drawer>
      )
    }
    render(<DrawerWithSelect />)
    const drawer = await screen.findByRole('dialog', { name: 'Deposit request' })
    const field = screen.getByRole('combobox', { name: /Processing time/ })
    field.focus()
    fireEvent.pointerDown(field, { pointerType: 'mouse', button: 0 })

    const sheet = await screen.findByRole('dialog', { name: 'Processing time' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Processing time' }), null))
    assert.ok(drawer.isConnected)
    await waitFor(() => assert.ok(document.activeElement === field))
  })

  test('a menu inside the phone drawer opens a sheet above it; Escape, Done and an item each close only the sheet and return focus', async () => {
    mockPhone(true)
    const picked: string[] = []
    function DrawerWithMenu() {
      const [open, setOpen] = useState(true)
      return (
        <Drawer open={open} onOpenChange={setOpen} title="Deposit request">
          <Menu trigger={<button type="button">More actions</button>}>
            <MenuItem onSelect={() => picked.push('export')}>Export CSV</MenuItem>
          </Menu>
        </Drawer>
      )
    }
    render(<DrawerWithMenu />)
    const drawer = await screen.findByRole('dialog', { name: 'Deposit request' })
    const trigger = screen.getByRole('button', { name: 'More actions' })
    trigger.focus()

    fireEvent.click(trigger)
    let sheet = await screen.findByRole('dialog', { name: 'More actions' })
    fireEvent.keyDown(within(sheet).getByRole('menu'), { key: 'Escape' })
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'More actions' }), null))
    assert.ok(drawer.isConnected)
    await waitFor(() => assert.ok(document.activeElement === trigger))

    fireEvent.click(trigger)
    sheet = await screen.findByRole('dialog', { name: 'More actions' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'More actions' }), null))
    await waitFor(() => assert.ok(document.activeElement === trigger))

    fireEvent.click(trigger)
    sheet = await screen.findByRole('dialog', { name: 'More actions' })
    fireEvent.click(within(sheet).getByRole('menuitem', { name: 'Export CSV' }))
    assert.deepEqual(picked, ['export'])
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'More actions' }), null))
    assert.ok(drawer.isConnected)
    await waitFor(() => assert.ok(document.activeElement === trigger))
  })
})
