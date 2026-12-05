/**
 * Select on touch (owner, 2026-12-05: our own list on every device). A tap on the field or its label opens
 * the kit list in a bottom Sheet at every width, never the phone's native picker: the tap's touchend is
 * cancelled, so the browser derives no click, no focus and no picker from it. Choosing a row applies it and
 * closes the sheet; Done, Escape and the scrim close it unchanged. Focus goes back to the field face, not the
 * native select, which takes no focus during a touch at all (iOS raises its own picker for a select that
 * gains focus inside a tap). The native select stays the form control. DOM nodes are compared with
 * assert.ok(a === b) (see Combobox.test.tsx).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, test, vi } from 'vitest'
import { Select, type SelectOption, type SelectProps } from './Select'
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

/**
 * A finger on `element`: down, up `moved` px away, then the touchend the browser would turn into a click.
 * Returns false when that touchend was cancelled, i.e. the browser's own picker was kept shut.
 */
function tap(element: Element, moved = 0): boolean {
  const at = { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, clientY: 20 }
  fireEvent.pointerDown(element, { ...at, clientX: 20 })
  fireEvent.pointerUp(element, { ...at, clientX: 20 + moved })
  return fireEvent.touchEnd(element)
}

const MARKETS: readonly SelectOption[] = [
  { value: 'cricket', label: 'Cricket', group: 'Sports', description: '128' },
  { value: 'soccer', label: 'Soccer', group: 'Sports', description: '64' },
  { value: 'kabaddi', label: 'Kabaddi', group: 'Sports', disabled: true },
  { value: 'roulette', label: 'Roulette', group: 'Casino' },
]

const COUNTRIES: readonly SelectOption[] = [
  { value: 'AU', label: 'Australia' },
  { value: 'BD', label: 'Bangladesh' },
  { value: 'IN', label: 'India' },
  { value: 'ID', label: 'Indonesia' },
  { value: 'NP', label: 'Nepal' },
  { value: 'LK', label: 'Sri Lanka' },
  { value: 'AE', label: 'United Arab Emirates' },
]

/** A controlled Select, as pages use it. */
function Field({
  initial = 'cricket',
  onChange = () => {},
  ...props
}: Partial<Omit<SelectProps, 'onChange' | 'value'>> & { initial?: string; onChange?: (value: string) => void }) {
  const [value, setValue] = useState(initial)
  return (
    <Select
      label="Market"
      options={MARKETS}
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next)
        onChange(next)
      }}
    />
  )
}

const field = (name = 'Market') => screen.getByRole('combobox', { name }) as HTMLSelectElement

/** Counts the times the native select takes focus. */
function focusCount(select: HTMLSelectElement): () => number {
  let count = 0
  select.addEventListener('focus', () => {
    count += 1
  })
  return () => count
}

const rowNames = (list: HTMLElement) =>
  within(list)
    .getAllByRole('option')
    .map((option) => option.querySelector('span:not([aria-hidden])')?.textContent)

describe('Select by touch', () => {
  test('a tap opens the kit list in a sheet titled by the label, at desktop width too, instead of the native picker', async () => {
    mockPhone(false)
    render(<Field />)
    const select = field()
    const focuses = focusCount(select)

    assert.equal(tap(select), false, 'the touchend is cancelled: no click, no native picker')
    const sheet = await screen.findByRole('dialog', { name: 'Market' })
    assert.ok(within(sheet).getByRole('button', { name: 'Done' }))
    const list = within(sheet).getByRole('listbox', { name: 'Market' })
    assert.deepEqual(rowNames(list), ['Cricket', 'Soccer', 'Kabaddi', 'Roulette'])

    const sports = within(list).getByRole('group', { name: 'Sports' })
    assert.equal(within(sports).getAllByRole('option').length, 3)
    assert.ok(within(list).getByRole('group', { name: 'Casino' }))
    assert.ok(within(sports).getByText('128'), 'secondary text stays on the row')
    assert.equal(within(list).getByRole('option', { name: /Kabaddi/ }).getAttribute('aria-disabled'), 'true')
    const chosen = within(list).getByRole('option', { selected: true })
    assert.match(chosen.textContent ?? '', /Cricket/)
    assert.ok(chosen.querySelector('svg.tabler-icon-check'), 'the chosen row carries the tick')

    await waitFor(() => assert.ok(sheet.contains(document.activeElement), 'focus moves into the sheet'))
    assert.equal(focuses(), 0, 'the native select never took focus')
    assert.equal(select.getAttribute('aria-expanded'), 'true')
  })

  test('choosing a row applies it, closes the sheet and gives focus back to the field face', async () => {
    const onChange = vi.fn()
    render(<Field onChange={onChange} />)
    const select = field()
    const face = select.parentElement as HTMLElement
    const focuses = focusCount(select)

    tap(select)
    const sheet = await screen.findByRole('dialog', { name: 'Market' })
    fireEvent.click(within(sheet).getByRole('option', { name: /Roulette/ }))

    assert.deepEqual(onChange.mock.calls, [['roulette']])
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))
    await waitFor(() => assert.ok(document.activeElement === face))
    assert.equal(select.value, 'roulette')
    assert.equal(select.getAttribute('aria-expanded'), null)
    assert.equal(focuses(), 0)
    assert.equal(select.tabIndex, -1, 'while the face holds focus nothing hands it on to the select')

    // A disabled row is not chosen.
    tap(select)
    const again = await screen.findByRole('dialog', { name: 'Market' })
    fireEvent.click(within(again).getByRole('option', { name: /Kabaddi/ }))
    assert.equal(onChange.mock.calls.length, 1)
    assert.ok(screen.getByRole('dialog', { name: 'Market' }), 'still open')
  })

  test('the select is back in the tab order once focus leaves the face', async () => {
    render(
      <>
        <Field />
        <button type="button">Next</button>
      </>,
    )
    const select = field()
    tap(select)
    const sheet = await screen.findByRole('dialog', { name: 'Market' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.ok(document.activeElement === select.parentElement))
    assert.equal(select.tabIndex, -1)

    act(() => screen.getByRole('button', { name: 'Next' }).focus())
    assert.equal(select.tabIndex, 0)
  })

  test('Done, Escape and the scrim close it without a change; the arrows and Enter work in it', async () => {
    const onChange = vi.fn()
    render(<Field onChange={onChange} />)
    const select = field()
    const face = select.parentElement as HTMLElement
    const focuses = focusCount(select)

    tap(select)
    let sheet = await screen.findByRole('dialog', { name: 'Market' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))
    await waitFor(() => assert.ok(document.activeElement === face))
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.ok(document.activeElement === face, 'and stays there')
    assert.equal(focuses(), 0, 'the native select took no focus on the way')

    tap(select)
    sheet = await screen.findByRole('dialog', { name: 'Market' })
    fireEvent.keyDown(within(sheet).getByRole('listbox'), { key: 'Escape' })
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))

    tap(select)
    sheet = await screen.findByRole('dialog', { name: 'Market' })
    fireEvent.pointerDown(sheet.parentElement as HTMLElement)
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))
    assert.deepEqual(onChange.mock.calls, [])

    tap(select)
    sheet = await screen.findByRole('dialog', { name: 'Market' })
    const list = within(sheet).getByRole('listbox')
    await waitFor(() => assert.ok(document.activeElement === list))
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    fireEvent.keyDown(list, { key: 'Enter' })
    assert.deepEqual(onChange.mock.calls, [['soccer']])
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))
  })

  test('after a touch, a mouse press on a desktop opens the popover again', async () => {
    mockPhone(false)
    render(<Field />)
    const select = field()
    tap(select)
    const sheet = await screen.findByRole('dialog', { name: 'Market' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))

    fireEvent.pointerDown(select, { pointerType: 'mouse', button: 0 })
    await screen.findByRole('listbox', { name: 'Market' })
    assert.ok(screen.queryByRole('dialog') === null, 'a popover, not a sheet')
    assert.ok(document.activeElement === select)
  })

  test('on a phone a tap opens the sheet as well', async () => {
    mockPhone(true)
    render(<Field />)
    assert.equal(tap(field()), false)
    assert.ok(await screen.findByRole('dialog', { name: 'Market' }))
  })

  test('a tap on the visible label opens it too, and the label does not hand focus to the select', async () => {
    render(<Field layout="stacked" />)
    const select = field()
    const focuses = focusCount(select)
    const label = screen.getByText('Market', { selector: 'label' })

    assert.equal(tap(label), false, 'the label is not activated')
    assert.ok(await screen.findByRole('dialog', { name: 'Market' }))
    assert.equal(focuses(), 0)
  })

  test('a touch that slides off or turns into a scroll is left to the browser', () => {
    render(<Field />)
    const select = field()
    assert.equal(tap(select, 30), true)

    fireEvent.pointerDown(select, { pointerType: 'touch', pointerId: 8, isPrimary: true, button: 0 })
    fireEvent.pointerCancel(select, { pointerType: 'touch', pointerId: 8, isPrimary: true })
    assert.equal(fireEvent.touchEnd(select), true)
    assert.ok(screen.queryByRole('dialog') === null)
    assert.ok(screen.queryByRole('listbox') === null)
  })

  test('disabled and loading selects ignore a tap', () => {
    const { rerender } = render(<Select label="Market" disabled options={MARKETS} value="cricket" onChange={() => {}} />)
    assert.equal(tap(field()), true)
    rerender(<Select label="Market" loading options={MARKETS} value="cricket" onChange={() => {}} />)
    assert.equal(tap(field()), true)
    assert.ok(screen.queryByRole('dialog') === null)
  })

  test('a long list: the search box sits on top of the sheet unfocused, so no keyboard rises; it filters and Enter chooses', async () => {
    const onChange = vi.fn()
    render(<Field label="Country" options={COUNTRIES} initial="NP" onChange={onChange} />)
    tap(field('Country'))
    const sheet = await screen.findByRole('dialog', { name: 'Country' })
    const search = within(sheet).getByRole('textbox', { name: 'Search Country' })
    const list = within(sheet).getByRole('listbox', { name: 'Country' })
    await waitFor(() => assert.ok(document.activeElement === list, 'the list, not the search box, has focus'))

    fireEvent.change(search, { target: { value: 'lanka' } })
    assert.deepEqual(rowNames(list), ['Sri Lanka'])
    fireEvent.keyDown(search, { key: 'Enter' })
    assert.deepEqual(onChange.mock.calls, [['LK']])
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))
  })

  test('on a phone a mouse press gets the same sheet search, unfocused', async () => {
    mockPhone(true)
    render(<Field label="Country" options={COUNTRIES} initial="NP" />)
    fireEvent.pointerDown(field('Country'), { pointerType: 'mouse', button: 0 })
    const sheet = await screen.findByRole('dialog', { name: 'Country' })
    const list = within(sheet).getByRole('listbox', { name: 'Country' })
    await waitFor(() => assert.ok(document.activeElement === list))
    assert.ok(within(sheet).getByRole('textbox', { name: 'Search Country' }))
  })

  test('the native select stays the form control: a choice in the sheet submits under its name', async () => {
    render(
      <form aria-label="Filters">
        <Field name="market" required />
      </form>,
    )
    const select = field()
    assert.equal(select.required, true)
    tap(select)
    const sheet = await screen.findByRole('dialog', { name: 'Market' })
    fireEvent.click(within(sheet).getByRole('option', { name: /Soccer/ }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))
    const form = screen.getByRole('form', { name: 'Filters' }) as HTMLFormElement
    assert.equal(new FormData(form).get('market'), 'soccer')
  })
})

describe('Select sheet tap targets', () => {
  test('rows and the search box are at least a control tall', () => {
    const listbox = readFileSync(join(__dirname, 'Listbox.module.css'), 'utf8')
    const option = /\n\.option\s*\{([^}]*)\}/.exec(listbox)?.[1] ?? ''
    assert.match(option, /min-height:\s*var\(--ctl\)/)
    const select = readFileSync(join(__dirname, 'Select.module.css'), 'utf8')
    const search = /\n\.search\s*\{([^}]*)\}/.exec(select)?.[1] ?? ''
    assert.match(search, /height:\s*var\(--ctl\)/)
  })
})
