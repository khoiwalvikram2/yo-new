/**
 * The phone bottom sheet and the pickers that switch to it. On a phone (up to 639px) a picker's list or
 * panel opens as a modal sheet titled by the field, with a Done button; wider, it stays a popover. The sheet
 * takes focus and gives it back to the field, and inside an open drawer it closes alone.
 * DOM nodes are compared with assert.ok(a === b) (see Combobox.test.tsx).
 */
import assert from 'node:assert/strict'
import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, test, vi } from 'vitest'
import { Drawer } from './Drawer'
import { Combobox } from './Combobox'
import { Menu, MenuItem } from './Menu'
import { MultiSelect } from './MultiSelect'
import { Popover } from './Popover'
import { Select, type SelectOption } from './Select'
import { Sheet } from './Sheet'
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

const PROCESSING: readonly SelectOption[] = [
  { value: 'instant', label: 'Instant' },
  { value: '30m', label: 'Within 30 minutes' },
  { value: '2h', label: 'Within 2 hours' },
  { value: 'day', label: 'Same day' },
]

/** A mouse press: the press that opens Select's themed list (touch keeps the native picker). */
const press = (element: Element) => fireEvent.pointerDown(element, { pointerType: 'mouse', button: 0 })

function ProcessingTime({ onChange = () => {} }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState('instant')
  return (
    <Select
      label="Processing time"
      options={PROCESSING}
      value={value}
      onChange={(next) => {
        setValue(next)
        onChange(next)
      }}
    />
  )
}

const field = (name = 'Processing time') => screen.getByRole('combobox', { name }) as HTMLSelectElement

describe('Sheet', () => {
  test('is a dialog named by its title, with a Done button and an optional footer', async () => {
    const onOpenChange = vi.fn()
    render(
      <Sheet open onOpenChange={onOpenChange} title="Processing time" footer={<button type="button">Clear</button>}>
        <p>Choices</p>
      </Sheet>,
    )
    const sheet = await screen.findByRole('dialog', { name: 'Processing time' })
    assert.ok(within(sheet).getByText('Choices'))
    assert.ok(within(sheet).getByRole('button', { name: 'Clear' }))

    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    assert.deepEqual(onOpenChange.mock.calls, [[false]])
  })

  test('Escape and a press on the scrim ask it to close', async () => {
    const onOpenChange = vi.fn()
    render(
      <Sheet open onOpenChange={onOpenChange} title="Rows per page">
        <p>Choices</p>
      </Sheet>,
    )
    const sheet = await screen.findByRole('dialog', { name: 'Rows per page' })
    fireEvent.keyDown(sheet, { key: 'Escape' })
    fireEvent.pointerDown(sheet.parentElement as HTMLElement)
    assert.deepEqual(onOpenChange.mock.calls, [[false], [false]])
  })
})

describe('pickers on a phone', () => {
  test('on a phone a select opens as a sheet titled by its label', async () => {
    mockPhone(true)
    render(<ProcessingTime />)
    press(field())

    const sheet = await screen.findByRole('dialog', { name: 'Processing time' })
    assert.ok(within(sheet).getByRole('button', { name: 'Done' }))
    const list = within(sheet).getByRole('listbox', { name: 'Processing time' })
    assert.equal(within(list).getByRole('option', { selected: true }).textContent, 'Instant')
    await waitFor(() => assert.ok(sheet.contains(document.activeElement), 'focus moves into the sheet'))
  })

  test('on a wider screen a select still opens as a popover', async () => {
    mockPhone(false)
    render(<ProcessingTime />)
    press(field())

    await screen.findByRole('listbox', { name: 'Processing time' })
    assert.equal(screen.queryByRole('dialog'), null)
    assert.equal(screen.queryByRole('button', { name: 'Done' }), null)
    assert.ok(document.activeElement === field(), 'the field keeps focus')
  })

  test('choosing an option on a phone closes the sheet and returns focus to the field', async () => {
    mockPhone(true)
    const onChange = vi.fn()
    render(<ProcessingTime onChange={onChange} />)
    press(field())
    const sheet = await screen.findByRole('dialog', { name: 'Processing time' })

    fireEvent.click(within(sheet).getByRole('option', { name: 'Within 2 hours' }))
    assert.deepEqual(onChange.mock.calls, [['2h']])
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
    await waitFor(() => assert.ok(document.activeElement === field()))
  })

  test('the keyboard works in the sheet: arrows move, Enter chooses', async () => {
    mockPhone(true)
    const onChange = vi.fn()
    render(<ProcessingTime onChange={onChange} />)
    press(field())
    const sheet = await screen.findByRole('dialog', { name: 'Processing time' })
    const list = within(sheet).getByRole('listbox')
    await waitFor(() => assert.ok(document.activeElement === list))

    fireEvent.keyDown(list, { key: 'ArrowDown' })
    const active = document.getElementById(list.getAttribute('aria-activedescendant') ?? '')
    assert.equal(active?.textContent, 'Within 30 minutes')
    fireEvent.keyDown(list, { key: 'Enter' })
    assert.deepEqual(onChange.mock.calls, [['30m']])
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
  })

  test('a select opened from inside an open drawer on a phone leaves the drawer mounted', async () => {
    mockPhone(true)
    function DrawerWithSelect() {
      const [open, setOpen] = useState(true)
      return (
        <Drawer open={open} onOpenChange={setOpen} title="Deposit request">
          <ProcessingTime />
        </Drawer>
      )
    }
    render(<DrawerWithSelect />)
    const drawer = await screen.findByRole('dialog', { name: 'Deposit request' })
    await waitFor(() => assert.ok(drawer.contains(document.activeElement), 'the drawer has placed its own focus'))
    const drawerTitle = screen.getByText('Deposit request')

    press(field())
    let sheet = await screen.findByRole('dialog', { name: 'Processing time' })
    assert.ok(drawerTitle.isConnected, 'the drawer stays while the sheet is open')
    fireEvent.click(within(sheet).getByRole('option', { name: 'Same day' }))
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Processing time' }), null))
    assert.ok(drawerTitle.isConnected, 'and after it closes')
    await waitFor(() => assert.ok(document.activeElement === field()))

    // Escape and the sheet's scrim close the sheet alone, never the drawer under it.
    press(field())
    sheet = await screen.findByRole('dialog', { name: 'Processing time' })
    fireEvent.keyDown(within(sheet).getByRole('listbox'), { key: 'Escape' })
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Processing time' }), null))
    press(field())
    sheet = await screen.findByRole('dialog', { name: 'Processing time' })
    fireEvent.pointerDown(sheet.parentElement as HTMLElement)
    await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Processing time' }), null))
    assert.ok(drawerTitle.isConnected)
    await waitFor(() => assert.ok(document.activeElement === field()))
  })

  test('opening a second picker closes the first', async () => {
    mockPhone(false)
    render(
      <>
        <ProcessingTime />
        <Select label="Bank" options={[{ value: 'hdfc', label: 'HDFC Bank' }]} value="hdfc" onChange={() => {}} />
        <Menu trigger={<button type="button">More actions</button>}>
          <MenuItem>Export CSV</MenuItem>
        </Menu>
      </>,
    )
    press(field())
    await screen.findByRole('listbox', { name: 'Processing time' })

    press(field('Bank'))
    await screen.findByRole('listbox', { name: 'Bank' })
    assert.equal(screen.queryByRole('listbox', { name: 'Processing time' }), null)

    const more = screen.getByRole('button', { name: 'More actions' })
    fireEvent.pointerDown(more)
    fireEvent.click(more)
    await screen.findByRole('menu')
    await waitFor(() => assert.equal(screen.queryByRole('listbox'), null))
  })

  test('on a phone a multi-select opens as a sheet and stays open while values are picked', async () => {
    mockPhone(true)
    const onChange = vi.fn()
    render(
      <MultiSelect
        label="Whitelabels"
        options={[
          { value: 'rose', label: 'rosebet.club' },
          { value: 'royal', label: 'RoyalBet' },
        ]}
        onChange={onChange}
      />,
    )
    const input = screen.getByRole('combobox', { name: 'Whitelabels' }) as HTMLInputElement
    assert.equal(input.readOnly, true, 'no keyboard pops up for a field whose choices are in a sheet')
    input.focus()
    fireEvent.click(input)

    const sheet = await screen.findByRole('dialog', { name: 'Whitelabels' })
    await waitFor(() => assert.ok(sheet.contains(document.activeElement)))
    fireEvent.click(within(sheet).getByRole('option', { name: 'RoyalBet' }))
    fireEvent.click(within(sheet).getByRole('option', { name: 'rosebet.club' }))
    assert.deepEqual(onChange.mock.calls.at(-1)?.[0], ['royal', 'rose'])
    assert.ok(screen.getByRole('dialog', { name: 'Whitelabels' }), 'still open')

    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
    await waitFor(() => assert.ok(document.activeElement === input))
  })

  test('on a phone a combobox keeps its list beside the input it types into', async () => {
    mockPhone(true)
    render(<Combobox label="Bank" options={[{ value: 'hdfc', label: 'HDFC Bank' }]} />)
    const input = screen.getByRole('combobox', { name: 'Bank' })
    input.focus()
    fireEvent.change(input, { target: { value: 'hd' } })

    await screen.findByRole('listbox', { name: 'Bank' })
    assert.equal(screen.queryByRole('dialog'), null)
    assert.ok(document.activeElement === input)
  })

  test('on a phone a menu opens as a sheet named by its trigger, and an item closes it', async () => {
    mockPhone(true)
    const onSelect = vi.fn()
    render(
      <Menu trigger={<button type="button">More actions</button>}>
        <MenuItem onSelect={onSelect}>Export CSV</MenuItem>
      </Menu>,
    )
    const trigger = screen.getByRole('button', { name: 'More actions' })
    fireEvent.click(trigger)

    const sheet = await screen.findByRole('dialog', { name: 'More actions' })
    fireEvent.click(within(sheet).getByRole('menuitem', { name: 'Export CSV' }))
    assert.equal(onSelect.mock.calls.length, 1)
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
    await waitFor(() => assert.ok(document.activeElement === trigger))
  })

  test('on a phone a popover opens as a sheet titled by its label', async () => {
    mockPhone(true)
    render(
      <Popover label="Why is this on hold?" arrow trigger={<button type="button">On hold</button>}>
        <p>The account name differs from KYC.</p>
      </Popover>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'On hold' }))

    const sheet = await screen.findByRole('dialog', { name: 'Why is this on hold?' })
    assert.ok(within(sheet).getByText('The account name differs from KYC.'))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
  })
})
