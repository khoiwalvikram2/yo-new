/**
 * The period field: one button stating the period in force, which opens the period panel — a popover from
 * 640px, a bottom sheet below. What the button says is the range and the name it goes by; a period with no
 * days to state (all dates, or a page preset whose days the field was not given) is named alone.
 * Today is pinned to Tuesday 22 Sep 2026 through the `today` prop; usePhonePresentation reads the phone
 * media query, so the sheet tests stub it first.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DateRangeField } from './DateRangeField'
import type { DateRangeApply } from './DateRangePanel'
import { PHONE_MAX } from './usePhonePresentation'
import { pickCalendarDay, pickCalendarRange } from '@/ui/testing/calendarRange'

const TODAY = '2026-09-22'

const OVERVIEW_PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7days', label: '7D' },
  { value: 'custom', label: 'Custom' },
]

const DEPOSIT_PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'last7days', label: 'Last 7 days' },
  { value: 'last30days', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
]

const realMatchMedia = window.matchMedia

/** Stubs the media query usePhonePresentation reads, so the next render is a phone's. */
function mockPhone(): void {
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

function renderField(overrides: Partial<React.ComponentProps<typeof DateRangeField>> = {}) {
  const applied: DateRangeApply[] = []
  const reset = vi.fn()
  render(
    <DateRangeField
      presets={OVERVIEW_PRESETS}
      appliedPreset="today"
      today={TODAY}
      onApply={(value) => applied.push(value)}
      onReset={reset}
      {...overrides}
    />,
  )
  return { applied, reset }
}

const chip = (name: string) => within(screen.getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name })

describe('DateRangeField', () => {
  test('a quick range in force is stated as its days and its name', () => {
    renderField()
    const trigger = screen.getByRole('button', { name: 'Period: 22 Sep 2026 – 22 Sep 2026, Today' })
    assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog')
    assert.ok(trigger.querySelector('svg.tabler-icon-calendar'))
    assert.match(trigger.textContent ?? '', /22 Sep 2026 – 22 Sep 2026/)
    assert.match(trigger.textContent ?? '', /Today/)
  })

  test('a page preset whose days the field was not given is named alone, and is not offered as a chip', async () => {
    renderField({ presets: DEPOSIT_PRESETS, appliedPreset: 'last30days', label: 'Date range' })
    fireEvent.click(screen.getByRole('button', { name: 'Date range: Last 30 days' }))

    const dialog = await screen.findByRole('dialog', { name: 'Date range' })
    assert.ok(within(dialog).getByRole('group', { name: 'Quick ranges' }))
    assert.ok(chip('Yesterday'), 'the quick ranges are the same on every page')
    assert.ok(within(dialog).queryByRole('button', { name: 'Last 7 days' }) === null)
  })

  test('"all dates" is named alone', () => {
    renderField({ presets: [{ value: 'all', label: 'All dates' }, { value: 'custom', label: 'Custom range' }], appliedPreset: 'all', label: 'Date range' })
    assert.ok(screen.getByRole('button', { name: 'Date range: All dates' }))
  })

  test('a custom range is stated as its days; it takes a quick range\'s name when it is one, and a caller may override the text', () => {
    const { rerender } = render(
      <DateRangeField presets={OVERVIEW_PRESETS} appliedPreset="custom" appliedFrom="2026-09-01" appliedTo="2026-09-22" today={TODAY} onApply={() => {}} onReset={() => {}} />,
    )
    assert.ok(screen.getByRole('button', { name: 'Period: 01 Sep 2026 – 22 Sep 2026, Custom' }))

    rerender(
      <DateRangeField presets={OVERVIEW_PRESETS} appliedPreset="custom" appliedFrom="2026-09-14" appliedTo="2026-09-20" today={TODAY} onApply={() => {}} onReset={() => {}} />,
    )
    assert.ok(screen.getByRole('button', { name: 'Period: 14 Sep 2026 – 20 Sep 2026, Last week' }))

    rerender(
      <DateRangeField presets={OVERVIEW_PRESETS} appliedPreset="custom" appliedFrom="2026-09-01" appliedTo="2026-09-22" valueLabel="1–22 Sep 2026" today={TODAY} onApply={() => {}} onReset={() => {}} />,
    )
    assert.ok(screen.getByRole('button', { name: 'Period: 1–22 Sep 2026' }))
  })

  test('Apply reports the draft, closes, and returns focus without changing controlled text itself', async () => {
    const state = renderField()
    const trigger = screen.getByRole('button', { name: /^Period:/ })
    trigger.focus()
    fireEvent.click(trigger)
    await screen.findByRole('dialog', { name: 'Period' })

    fireEvent.click(chip('Yesterday'))
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    assert.deepEqual(state.applied, [{ kind: 'preset', preset: 'yesterday' }])
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the popover closed'))
    await waitFor(() => assert.ok(document.activeElement === trigger, 'focus is back on the button'))
    assert.ok(screen.getByRole('button', { name: /Today$/ }), 'the owner has not updated its controlled value')
  })

  test('closing without Apply throws the staging away', async () => {
    const state = renderField()
    const trigger = screen.getByRole('button', { name: /^Period:/ })
    fireEvent.click(trigger)
    await screen.findByRole('dialog', { name: 'Period' })
    fireEvent.click(chip('Yesterday'))

    fireEvent.click(trigger)
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the popover closed'))
    fireEvent.click(trigger)
    await screen.findByRole('dialog', { name: 'Period' })

    assert.equal(chip('Today').getAttribute('aria-pressed'), 'true')
    assert.equal(chip('Yesterday').getAttribute('aria-pressed'), 'false')
    assert.deepEqual(state.applied, [])
  })

  test('Reset closes, returns focus, and delegates the controlled reset', async () => {
    const state = renderField({ appliedPreset: 'last7days' })
    const trigger = screen.getByRole('button', { name: 'Period: 7D' })
    trigger.focus()
    fireEvent.click(trigger)
    await screen.findByRole('dialog', { name: 'Period' })

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))

    assert.equal(state.reset.mock.calls.length, 1)
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the popover closed'))
    await waitFor(() => assert.ok(document.activeElement === trigger, 'focus is back on the button'))
  })

  test('disabled prevents the popover from opening', () => {
    renderField({ disabled: true })
    fireEvent.click(screen.getByRole('button', { name: /^Period:/ }))
    assert.ok(screen.queryByRole('dialog') === null)
  })

  test('below 640px it opens a modal sheet with the same panel; Apply reports and closes it', async () => {
    mockPhone()
    const state = renderField()
    fireEvent.click(screen.getByRole('button', { name: /^Period:/ }))

    const sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    assert.equal(sheet.getAttribute('aria-modal'), 'true')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Last month' }))
    assert.ok(within(sheet).getByText('01 Aug 2026 – 31 Aug 2026'))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Apply' }))

    assert.deepEqual(state.applied, [{ kind: 'custom', from: '2026-08-01', to: '2026-08-31' }])
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the sheet closed'))
  })

  test('Done in the sheet applies a staged range that differs from the one in force, closes, and returns focus', async () => {
    mockPhone()
    const state = renderField()
    const trigger = screen.getByRole('button', { name: /^Period:/ })
    trigger.focus()
    fireEvent.click(trigger)
    const sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Yesterday' }))

    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))

    assert.deepEqual(state.applied, [{ kind: 'preset', preset: 'yesterday' }], 'as Apply would send it')
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the sheet closed'))
    await waitFor(() => assert.ok(document.activeElement === trigger, 'focus is back on the button'))
  })

  test('Done applies a range picked on the calendar, and the all-dates choice', async () => {
    mockPhone()
    const state = renderField({
      presets: [{ value: 'all', label: 'All dates' }, ...DEPOSIT_PRESETS],
      appliedPreset: 'today',
      label: 'Date range',
    })
    fireEvent.click(screen.getByRole('button', { name: /^Date range:/ }))
    let sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    pickCalendarRange(sheet, '2026-09-03', '2026-09-09')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    assert.deepEqual(state.applied, [{ kind: 'custom', from: '2026-09-03', to: '2026-09-09' }])
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))

    fireEvent.click(screen.getByRole('button', { name: /^Date range:/ }))
    sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'All dates' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    assert.deepEqual(state.applied.at(-1), { kind: 'preset', preset: 'all' })
  })

  test('Done only closes when nothing new is staged, or only the first day of a range', async () => {
    mockPhone()
    const state = renderField()
    fireEvent.click(screen.getByRole('button', { name: /^Period:/ }))
    let sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the sheet closed'))

    fireEvent.click(screen.getByRole('button', { name: /^Period:/ }))
    sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Yesterday' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Today' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'staged back to the period in force'))

    fireEvent.click(screen.getByRole('button', { name: /^Period:/ }))
    sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    pickCalendarDay(sheet, '2026-09-10')
    assert.ok(within(sheet).getByText('Pick the end date'))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'an unfinished range is not applied'))

    assert.deepEqual(state.applied, [])
  })

  test('Escape and a press on the scrim throw the staging away', async () => {
    mockPhone()
    const state = renderField()
    fireEvent.click(screen.getByRole('button', { name: /^Period:/ }))
    let sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Yesterday' }))
    fireEvent.keyDown(sheet, { key: 'Escape' })
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))

    fireEvent.click(screen.getByRole('button', { name: /^Period:/ }))
    sheet = await screen.findByRole('dialog', { name: 'Select dates' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Last week' }))
    fireEvent.pointerDown(sheet.parentElement as HTMLElement)
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null))

    assert.deepEqual(state.applied, [])
  })
})
