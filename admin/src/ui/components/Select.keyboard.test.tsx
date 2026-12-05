/**
 * Select from the keyboard (owner, 2026-12-05: "not the native one, our own dropdown", on every device). On a
 * closed select every key that would open the browser's popup opens the kit list instead, its default
 * prevented so the native popup never shows: Space, Enter, Alt+ArrowDown / Alt+ArrowUp, F4, and the plain
 * arrows (some browsers open on those). Which option is active as it opens follows the APG select-only
 * combobox: the chosen one, except ArrowUp, which starts at the first option. Letters stay the native
 * typeahead, and Tab moves on. DOM nodes are compared with assert.ok(a === b) (see Combobox.test.tsx).
 */
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, test, vi } from 'vitest'
import { Select, type SelectOption } from './Select'
import { PHONE_MAX } from './usePhonePresentation'

const realMatchMedia = window.matchMedia

/** Stubs the media query usePhonePresentation reads, so the next render is a phone. */
function mockPhone() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query === `(max-width: ${PHONE_MAX}px)`,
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

const CURRENCIES: readonly SelectOption[] = [
  { value: 'INR', label: '₹ INR' },
  { value: 'USD', label: '$ USD' },
  { value: 'EUR', label: '€ EUR', disabled: true },
  { value: 'GBP', label: '£ GBP' },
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

const field = (name = 'Currency') => screen.getByRole('combobox', { name }) as HTMLSelectElement

/** The label of the option the field points at with aria-activedescendant. */
function activeLabel(owner: Element): string | null {
  const id = owner.getAttribute('aria-activedescendant')
  return (id ? document.getElementById(id) : null)?.querySelector('span:not([aria-hidden])')?.textContent ?? null
}

/** The opening keys, with the option each leaves active when the chosen one is $ USD. */
const OPENING_KEYS: ReadonlyArray<{ name: string; init: { key: string; altKey?: boolean }; active: string }> = [
  { name: 'Space', init: { key: ' ' }, active: '$ USD' },
  { name: 'Enter', init: { key: 'Enter' }, active: '$ USD' },
  { name: 'Alt+ArrowDown', init: { key: 'ArrowDown', altKey: true }, active: '$ USD' },
  { name: 'Alt+ArrowUp', init: { key: 'ArrowUp', altKey: true }, active: '$ USD' },
  { name: 'F4', init: { key: 'F4' }, active: '$ USD' },
  { name: 'ArrowDown', init: { key: 'ArrowDown' }, active: '$ USD' },
  { name: 'ArrowUp', init: { key: 'ArrowUp' }, active: '₹ INR' },
]

describe('Select from the keyboard', () => {
  for (const { name, init, active } of OPENING_KEYS) {
    test(`${name} on a closed select opens the kit list, never the native popup; Escape closes it and keeps the value`, async () => {
      const onChange = vi.fn()
      const outer: string[] = []
      render(
        <div onKeyDown={(event) => outer.push(event.key)}>
          <Select label="Currency" options={CURRENCIES} value="USD" onChange={onChange} />
        </div>,
      )
      const select = field()
      select.focus()

      assert.equal(fireEvent.keyDown(select, init), false, 'default prevented: the browser opens no popup')
      const list = await screen.findByRole('listbox', { name: 'Currency' })
      assert.ok(screen.queryByRole('dialog') === null, 'a popover beside the field, not a sheet')
      assert.equal(select.getAttribute('aria-expanded'), 'true')
      assert.equal(select.getAttribute('aria-controls'), list.id)
      assert.ok(document.activeElement === select, 'focus stays on the select')
      assert.equal(activeLabel(select), active)

      assert.equal(fireEvent.keyDown(select, { key: 'Escape' }), false)
      await waitFor(() => assert.ok(screen.queryByRole('listbox') === null))
      assert.equal(select.value, 'USD')
      assert.deepEqual(onChange.mock.calls, [])
      assert.ok(document.activeElement === select)
      assert.deepEqual(outer, [], 'neither key reaches an enclosing handler such as a Dialog')
    })
  }

  test('opened from the keyboard, the arrows and Enter choose as with the mouse', async () => {
    const onChange = vi.fn()
    render(<Select label="Currency" options={CURRENCIES} value="INR" onChange={onChange} />)
    const select = field()
    select.focus()
    fireEvent.keyDown(select, { key: 'ArrowDown' })
    await screen.findByRole('listbox', { name: 'Currency' })
    assert.equal(activeLabel(select), '₹ INR', 'opening does not move or choose')
    assert.deepEqual(onChange.mock.calls, [])

    fireEvent.keyDown(select, { key: 'ArrowDown' })
    assert.equal(activeLabel(select), '$ USD')
    assert.equal(fireEvent.keyDown(select, { key: 'Enter' }), false)
    assert.deepEqual(onChange.mock.calls, [['USD']])
    await waitFor(() => assert.ok(screen.queryByRole('listbox') === null))
    assert.ok(document.activeElement === select)
  })

  test('Space and Enter on the open list choose and close it, so a second press does not reopen it', async () => {
    const onChange = vi.fn()
    render(<Select label="Currency" options={CURRENCIES} value="INR" onChange={onChange} />)
    const select = field()
    select.focus()
    fireEvent.keyDown(select, { key: ' ' })
    await screen.findByRole('listbox', { name: 'Currency' })
    fireEvent.keyDown(select, { key: ' ' })
    await waitFor(() => assert.ok(screen.queryByRole('listbox') === null))
    assert.deepEqual(onChange.mock.calls, [], 'the shown option again: no change')
  })

  test('letters stay the native typeahead: nothing opens, nothing is prevented, and a Space inside the string is part of it', () => {
    render(<Select label="Currency" options={CURRENCIES} value="INR" onChange={() => {}} />)
    const select = field()
    select.focus()
    assert.equal(fireEvent.keyDown(select, { key: 'g' }), true)
    assert.equal(fireEvent.keyDown(select, { key: ' ' }), true, 'typed straight after a letter, Space searches')
    assert.ok(screen.queryByRole('listbox') === null)
  })

  test('Tab, Escape, Home, End and keys with Ctrl, Cmd or Alt are left to the browser', () => {
    render(<Select label="Currency" options={CURRENCIES} value="INR" onChange={() => {}} />)
    const select = field()
    select.focus()
    for (const init of [
      { key: 'Tab' },
      { key: 'Escape' },
      { key: 'Home' },
      { key: 'End' },
      { key: 'Enter', ctrlKey: true },
      { key: 'Enter', metaKey: true },
      { key: 'ArrowDown', metaKey: true },
      { key: 'F4', altKey: true },
      { key: ' ', ctrlKey: true },
    ]) {
      assert.equal(fireEvent.keyDown(select, init), true, JSON.stringify(init))
    }
    assert.ok(screen.queryByRole('listbox') === null)
  })

  test('disabled and loading selects, and a caller that prevents the key, open nothing', () => {
    const { rerender } = render(<Select label="Currency" disabled options={CURRENCIES} value="INR" onChange={() => {}} />)
    assert.equal(fireEvent.keyDown(field(), { key: ' ' }), true)
    rerender(<Select label="Currency" loading options={CURRENCIES} value="INR" onChange={() => {}} />)
    assert.equal(fireEvent.keyDown(field(), { key: 'Enter' }), true)
    rerender(
      <Select
        label="Currency"
        options={CURRENCIES}
        value="INR"
        onChange={() => {}}
        onKeyDown={(event) => event.preventDefault()}
      />,
    )
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    assert.ok(screen.queryByRole('listbox') === null)
  })

  test('a long list opened from the keyboard focuses its search box on the chosen option', async () => {
    render(<Select label="Country" options={COUNTRIES} value="NP" onChange={() => {}} />)
    const select = field('Country')
    select.focus()
    fireEvent.keyDown(select, { key: 'Enter' })
    const search = await screen.findByRole('textbox', { name: 'Search Country' })
    await waitFor(() => assert.ok(document.activeElement === search))
    assert.equal(activeLabel(search), 'Nepal')
  })

  test('on a phone the keyboard opens the sheet; Escape closes it and focus is back on the select', async () => {
    mockPhone()
    const onChange = vi.fn()
    render(<Select label="Currency" options={CURRENCIES} value="USD" onChange={onChange} />)
    const select = field()
    select.focus()
    assert.equal(fireEvent.keyDown(select, { key: ' ' }), false)
    const sheet = await screen.findByRole('dialog', { name: 'Currency' })
    const list = within(sheet).getByRole('listbox', { name: 'Currency' })
    await waitFor(() => assert.ok(document.activeElement === list))

    fireEvent.keyDown(list, { key: 'Escape' })
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))
    await waitFor(() => assert.ok(document.activeElement === select))
    assert.equal(select.value, 'USD')
    assert.deepEqual(onChange.mock.calls, [])
  })
})
