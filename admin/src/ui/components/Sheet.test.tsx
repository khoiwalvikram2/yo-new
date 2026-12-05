/**
 * The phone bottom sheet and the pickers that switch to it. On a phone (up to 639px) a picker's list or
 * panel opens as a modal sheet titled by the field, with a Done button; wider, it stays a popover. The sheet
 * takes focus and gives it back to the field, and inside an open drawer it closes alone.
 * DOM nodes are compared with assert.ok(a === b) (see Combobox.test.tsx).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, test, vi } from 'vitest'
import { Drawer } from './Drawer'
import { Combobox } from './Combobox'
import { DateField } from './DateField'
import { DateTimeField } from './DateTimeField'
import { Menu, MenuItem } from './Menu'
import { MultiSelect } from './MultiSelect'
import { Popover } from './Popover'
import { Select, type SelectOption } from './Select'
import { Sheet } from './Sheet'
import { PHONE_MAX } from './usePhonePresentation'
import sheetStyles from './Sheet.module.css'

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

const BANKS = [
  { value: 'hdfc', label: 'HDFC Bank' },
  { value: 'icici', label: 'ICICI Bank' },
  { value: 'axis', label: 'Axis Bank' },
]

/** A mouse press: the press that opens Select's themed list (a finger's tap: Select.touch.test.tsx). */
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

  test('with onDone, Done calls it in place of closing; Escape and the scrim still ask to close', async () => {
    const onOpenChange = vi.fn()
    const onDone = vi.fn()
    render(
      <Sheet open onOpenChange={onOpenChange} onDone={onDone} title="Select dates">
        <p>Choices</p>
      </Sheet>,
    )
    const sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    assert.equal(onDone.mock.calls.length, 1)
    assert.deepEqual(onOpenChange.mock.calls, [])

    fireEvent.keyDown(sheet, { key: 'Escape' })
    fireEvent.pointerDown(sheet.parentElement as HTMLElement)
    assert.deepEqual(onOpenChange.mock.calls, [[false], [false]])
    assert.equal(onDone.mock.calls.length, 1)
  })

  test('a host that closes the sheet in onDone gets focus back on its trigger', async () => {
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Period
          </button>
          <Sheet open={open} onOpenChange={setOpen} onDone={() => setOpen(false)} title="Select dates">
            <button type="button">Yesterday</button>
          </Sheet>
        </>
      )
    }
    render(<Host />)
    const trigger = screen.getByRole('button', { name: 'Period' })
    trigger.focus()
    fireEvent.click(trigger)
    const sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    await waitFor(() => assert.ok(sheet.contains(document.activeElement), 'focus moves into the sheet'))

    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))
    await waitFor(() => assert.ok(document.activeElement === trigger))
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

  test('on a phone a multi-select searches in its sheet: typing filters and reports the text, Enter toggles', async () => {
    mockPhone(true)
    const onChange = vi.fn()
    const onInputChange = vi.fn()
    render(
      <MultiSelect
        label="Whitelabels"
        options={[
          { value: 'rose', label: 'rosebet.club' },
          { value: 'royal', label: 'RoyalBet' },
          { value: 'lotus', label: 'Lotus247' },
        ]}
        onChange={onChange}
        onInputChange={onInputChange}
      />,
    )
    const input = screen.getByRole('combobox', { name: 'Whitelabels' })
    input.focus()
    fireEvent.click(input)
    const sheet = await screen.findByRole('dialog', { name: 'Whitelabels' })

    const search = within(sheet).getByRole('textbox', { name: 'Search Whitelabels' })
    fireEvent.change(search, { target: { value: 'roy' } })
    assert.deepEqual(onInputChange.mock.calls[0], ['roy'])
    assert.deepEqual(within(sheet).getAllByRole('option').map((option) => option.textContent), ['RoyalBet'])

    fireEvent.keyDown(search, { key: 'Enter' })
    assert.deepEqual(onChange.mock.calls.at(-1)?.[0], ['royal'])
    assert.ok(screen.getByRole('dialog', { name: 'Whitelabels' }), 'the sheet stays open for more choices')
  })

  test('on a phone a server-searched multi-select shows the page\'s search text and its loading row', async () => {
    mockPhone(true)
    const searched = vi.fn()
    const onChange = vi.fn()
    // As PlayerSearchSelect: the page owns the text, searches the server and passes the results back.
    function PlayerSearch() {
      const [query, setQuery] = useState('')
      const loading = query === 'ch'
      const options = loading ? [] : query === 'cha' ? [{ value: 'u7', label: 'Charlie' }] : [{ value: 'u1', label: 'Alpha' }]
      return (
        <MultiSelect
          label="Players"
          hideLabel
          options={options}
          filter={false}
          inputValue={query}
          loading={loading}
          onInputChange={(text) => {
            searched(text)
            setQuery(text)
          }}
          onChange={onChange}
        />
      )
    }
    render(<PlayerSearch />)
    const input = screen.getByRole('combobox', { name: 'Players' })
    input.focus()
    fireEvent.click(input)
    const sheet = await screen.findByRole('dialog', { name: 'Players' })
    const search = within(sheet).getByRole('textbox', { name: 'Search Players' }) as HTMLInputElement

    fireEvent.change(search, { target: { value: 'ch' } })
    assert.deepEqual(searched.mock.calls, [['ch']])
    assert.equal(search.value, 'ch', 'the search box shows the text the page holds')
    assert.ok(within(sheet).getByText('Loading…'), 'the loading row, as on desktop')
    assert.equal(within(sheet).getByRole('listbox').getAttribute('aria-busy'), 'true')

    fireEvent.change(search, { target: { value: 'cha' } })
    assert.equal(search.value, 'cha')
    fireEvent.click(within(sheet).getByRole('option', { name: 'Charlie' }))
    assert.deepEqual(onChange.mock.calls.at(-1)?.[0], ['u7'])
  })

  test('on a phone a searchable select opens a sheet titled by its label, with its search box on top', async () => {
    mockPhone(true)
    render(<Combobox label="Bank" options={BANKS} />)
    const input = screen.getByRole('combobox', { name: 'Bank' }) as HTMLInputElement
    assert.equal(input.readOnly, true, 'the field takes no typing: the search lives in the sheet')
    input.focus()
    fireEvent.click(input)

    const sheet = await screen.findByRole('dialog', { name: 'Bank' })
    assert.ok(within(sheet).getByRole('button', { name: 'Done' }))
    const search = within(sheet).getByRole('textbox', { name: 'Search Bank' })
    await waitFor(() => assert.ok(sheet.contains(document.activeElement), 'focus moves into the sheet'))
    assert.ok(screen.getByRole('dialog', { name: 'Bank' }), 'the field losing focus to the sheet does not close it')

    fireEvent.change(search, { target: { value: 'ic' } })
    const names = within(sheet).getAllByRole('option').map((option) => option.textContent)
    assert.deepEqual(names, ['ICICI Bank'])
  })

  test('choosing an option in a searchable select on a phone closes the sheet and returns focus', async () => {
    mockPhone(true)
    const onChange = vi.fn()
    render(<Combobox label="Bank" options={BANKS} onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Bank' })
    input.focus()
    fireEvent.click(input)
    const sheet = await screen.findByRole('dialog', { name: 'Bank' })

    fireEvent.click(within(sheet).getByRole('option', { name: 'Axis Bank' }))
    assert.deepEqual(onChange.mock.calls.map(([value]) => value), ['axis'])
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
    await waitFor(() => assert.ok(document.activeElement === input))
    assert.equal((input as HTMLInputElement).value, 'Axis Bank')
  })

  test('on a wider screen a searchable select still opens a popover beside the input it types into', async () => {
    mockPhone(false)
    render(<Combobox label="Bank" options={BANKS} />)
    const input = screen.getByRole('combobox', { name: 'Bank' })
    input.focus()
    fireEvent.change(input, { target: { value: 'hd' } })

    await screen.findByRole('listbox', { name: 'Bank' })
    assert.equal(screen.queryByRole('dialog'), null)
    assert.ok(document.activeElement === input)
  })

  test('on a phone a date field opens its calendar in a sheet, and a day closes it', async () => {
    mockPhone(true)
    const onChange = vi.fn()
    render(<DateField label="Goes live on" value="2026-09-03" onChange={onChange} />)
    const pick = screen.getByRole('button', { name: 'Choose date' })
    fireEvent.click(pick)

    const sheet = await screen.findByRole('dialog', { name: 'Goes live on' })
    assert.ok(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.ok(sheet.contains(document.activeElement), 'focus is on a day in the sheet'))
    fireEvent.click(within(sheet).getByRole('button', { name: '10 September 2026' }))
    assert.deepEqual(onChange.mock.calls, [['2026-09-10']])
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
    await waitFor(() => assert.ok(document.activeElement === pick))
  })

  test('on a phone a date-time field opens its calendar in a sheet and keeps the typed time', async () => {
    mockPhone(true)
    const onChange = vi.fn()
    render(<DateTimeField label="Starts" value="2026-09-03T09:30" onChange={onChange} />)
    const pick = screen.getByRole('button', { name: 'Choose date' })
    fireEvent.click(pick)

    const sheet = await screen.findByRole('dialog', { name: 'Starts' })
    assert.ok(within(sheet).getByText('Time stays 09:30 IST'))
    fireEvent.click(within(sheet).getByRole('button', { name: '12 September 2026' }))
    assert.deepEqual(onChange.mock.calls, [['2026-09-12T09:30']])
    await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
    await waitFor(() => assert.ok(document.activeElement === pick))
  })

  test('on a wider screen a date field still opens its calendar as a popover', async () => {
    mockPhone(false)
    render(<DateField label="Goes live on" value="2026-09-03" onChange={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Choose date' }))

    await screen.findByRole('dialog', { name: 'Choose a date' })
    assert.equal(screen.queryByRole('dialog', { name: 'Goes live on' }), null)
    assert.equal(screen.queryByRole('button', { name: 'Done' }), null)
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

describe('Sheet tap target', () => {
  test('Done is at least a control tall and wide, though its text stays small', () => {
    const css = readFileSync(join(__dirname, 'Sheet.module.css'), 'utf8')
    const done = /\.done\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    assert.match(done, /min-width:\s*var\(--ctl\)/)
    assert.match(done, /min-height:\s*var\(--ctl\)/)
    render(
      <Sheet open onOpenChange={() => {}} title="Bank">
        <p>Body</p>
      </Sheet>,
    )
    assert.ok(screen.getByRole('button', { name: 'Done' }).classList.contains(sheetStyles.done))
  })
})
