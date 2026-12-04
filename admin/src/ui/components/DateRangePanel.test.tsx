/**
 * The panel every date filter opens: the same four quick ranges on every page, a calendar for any other
 * range, and one Apply. The cases that matter:
 * - nothing reaches the page until Apply, and Apply cannot be pressed with nothing staged;
 * - what Apply sends is the page's own preset where the page has that name, a custom range of days where
 *   it does not, so "Last week" works on a page whose model never heard of it;
 * - the days a page passes while a preset is in force are not taken for the applied range (several pages
 *   pass the days a custom range would start from).
 * Today is pinned to Tuesday 22 Sep 2026 through the `today` prop.
 */
import { test, describe, afterEach } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { DateRangePanel, type DateRangeApply } from './DateRangePanel'
import { pickCalendarDay, pickCalendarRange, shownCalendarMonth } from '@/ui/testing/calendarRange'
import styles from './DateRangePanel.module.css'

afterEach(cleanup)

const TODAY = '2026-09-22'

/** A page that knows Today and Yesterday by name, an older 7D preset, and custom ranges. */
const PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7days', label: '7D' },
  { value: 'custom', label: 'Custom' },
]

/** A page whose only named period is "no date filter". */
const ALL_OR_CUSTOM = [
  { value: 'all', label: 'All dates' },
  { value: 'custom', label: 'Custom range' },
]

function setup(overrides: Partial<React.ComponentProps<typeof DateRangePanel>> = {}) {
  const applied: DateRangeApply[] = []
  let resets = 0
  let dones = 0
  const view = render(
    <DateRangePanel
      presets={PRESETS}
      appliedPreset="today"
      today={TODAY}
      onApply={(payload) => applied.push(payload)}
      onReset={() => {
        resets += 1
      }}
      onDone={() => {
        dones += 1
      }}
      {...overrides}
    />,
  )
  return {
    applied,
    root: view.container,
    rerender: view.rerender,
    get resets() {
      return resets
    },
    get dones() {
      return dones
    },
  }
}

const chips = () => within(screen.getByRole('group', { name: 'Quick ranges' })).getAllByRole('button')
const chipNames = () => chips().map((chip) => chip.textContent)
const pressed = () => chips().filter((chip) => chip.getAttribute('aria-pressed') === 'true').map((chip) => chip.textContent)
const chip = (name: string) => within(screen.getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name })
const apply = () => screen.getByRole('button', { name: 'Apply' })
const markedDays = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('[data-day][aria-pressed="true"]'), (day) => (day as HTMLElement).dataset.day)

describe('DateRangePanel', () => {
  test('offers the same four quick ranges whatever presets the page has, with the applied one pressed', () => {
    setup()
    assert.deepEqual(chipNames(), ['Today', 'Yesterday', 'Last week', 'Last month'])
    assert.deepEqual(pressed(), ['Today'])
    assert.ok(screen.queryByRole('button', { name: '7D' }) === null, 'a page preset that is not a quick range is not offered')
    assert.ok(screen.getByText('22 Sep 2026 – 22 Sep 2026'))
    assert.ok(screen.getByText('1 day'))
  })

  test('a page that lists "all dates" gets it as a chip before the four', () => {
    setup({ presets: ALL_OR_CUSTOM, appliedPreset: 'all' })
    assert.deepEqual(chipNames(), ['All dates', 'Today', 'Yesterday', 'Last week', 'Last month'])
    assert.deepEqual(pressed(), ['All dates'])
    assert.ok(screen.getByText('All dates', { selector: 'span' }), 'the summary names it')
  })

  test('staging a chip changes nothing until Apply', () => {
    const state = setup()
    fireEvent.click(chip('Yesterday'))

    assert.deepEqual(pressed(), ['Yesterday'])
    assert.ok(screen.getByText('21 Sep 2026 – 21 Sep 2026'))
    assert.deepEqual(state.applied, [])
    assert.equal(state.dones, 0)

    fireEvent.click(apply())

    assert.deepEqual(state.applied, [{ kind: 'preset', preset: 'yesterday' }])
    assert.equal(state.dones, 1)
  })

  test('a quick range the page has no name for is sent as its days', () => {
    const state = setup()
    fireEvent.click(chip('Last week'))

    assert.ok(screen.getByText('14 Sep 2026 – 20 Sep 2026'))
    assert.ok(screen.getByText('7 days'))
    fireEvent.click(apply())

    assert.deepEqual(state.applied, [{ kind: 'custom', from: '2026-09-14', to: '2026-09-20' }])
  })

  test('a chip turns the calendar to its range', () => {
    const state = setup()
    fireEvent.click(chip('Last month'))

    assert.equal(shownCalendarMonth(state.root), '2026-08')
    assert.deepEqual(markedDays(state.root), ['2026-08-01', '2026-08-31'])
  })

  test('two days picked on the calendar apply as a custom range, whichever was picked first', () => {
    const state = setup()
    pickCalendarDay(state.root, '2026-09-20')

    assert.ok(screen.getByText('Pick the end date'), 'one day picked: it asks for the other')
    assert.deepEqual(pressed(), [])

    pickCalendarDay(state.root, '2026-09-10')

    assert.ok(screen.getByText('10 Sep 2026 – 20 Sep 2026'))
    assert.ok(screen.getByText('11 days'))
    fireEvent.click(apply())
    assert.deepEqual(state.applied, [{ kind: 'custom', from: '2026-09-10', to: '2026-09-20' }])
  })

  test('one picked day applies as a one-day range', () => {
    const state = setup()
    pickCalendarDay(state.root, '2026-09-10')
    fireEvent.click(apply())
    assert.deepEqual(state.applied, [{ kind: 'custom', from: '2026-09-10', to: '2026-09-10' }])
  })

  test('a picked range that is a quick range lights its chip and goes out under the name the page has for it', () => {
    const state = setup()
    pickCalendarRange(state.root, '2026-09-21', '2026-09-21')

    assert.deepEqual(pressed(), ['Yesterday'])
    fireEvent.click(apply())
    assert.deepEqual(state.applied, [{ kind: 'preset', preset: 'yesterday' }])
  })

  test('a range can be picked in a month far from today', () => {
    const state = setup()
    pickCalendarRange(state.root, '2025-12-29', '2026-01-04')
    fireEvent.click(apply())
    assert.deepEqual(state.applied, [{ kind: 'custom', from: '2025-12-29', to: '2026-01-04' }])
  })

  test('"all dates" is staged like a range and sent as the page\'s own preset', () => {
    const state = setup({ presets: ALL_OR_CUSTOM, appliedPreset: 'custom', appliedFrom: '2026-09-01', appliedTo: '2026-09-10' })
    assert.deepEqual(markedDays(state.root), ['2026-09-01', '2026-09-10'])

    fireEvent.click(chip('All dates'))

    assert.deepEqual(markedDays(state.root), [], 'no range is marked')
    fireEvent.click(apply())
    assert.deepEqual(state.applied, [{ kind: 'preset', preset: 'all' }])
  })

  test('a custom range in force opens staged on the calendar, on its month', () => {
    const state = setup({ appliedPreset: 'custom', appliedFrom: '2026-07-03', appliedTo: '2026-07-19' })
    assert.equal(shownCalendarMonth(state.root), '2026-07')
    assert.deepEqual(markedDays(state.root), ['2026-07-03', '2026-07-19'])
    assert.ok(screen.getByText('03 Jul 2026 – 19 Jul 2026'))
    assert.deepEqual(pressed(), [])
  })

  test('the days a page passes under a preset are not taken for the applied range', () => {
    // ExposurePage and the reports pass the days Custom would start from while "Today" is in force
    const state = setup({ appliedPreset: 'today', appliedFrom: '2026-08-24', appliedTo: '2026-09-22' })
    assert.deepEqual(markedDays(state.root), ['2026-09-22'])
    assert.deepEqual(pressed(), ['Today'])
  })

  test('a page preset that is not a quick range opens with nothing staged, and Apply says why it is blocked', () => {
    const state = setup({ appliedPreset: 'last7days', appliedFrom: '2026-09-16', appliedTo: '2026-09-22' })

    assert.deepEqual(pressed(), [])
    assert.deepEqual(markedDays(state.root), [])
    assert.equal(apply().getAttribute('aria-disabled'), 'true')
    const reason = document.getElementById(apply().getAttribute('aria-describedby') ?? '')
    assert.equal(reason?.textContent, 'Pick a range or a day')

    fireEvent.click(apply())
    assert.deepEqual(state.applied, [])
    assert.equal(state.dones, 0, 'the host stays open')
  })

  test('showAppliedRange takes the passed days as the range in force for any preset', () => {
    const state = setup({ appliedPreset: 'last7days', appliedFrom: '2026-09-16', appliedTo: '2026-09-22', showAppliedRange: true })
    assert.deepEqual(markedDays(state.root), ['2026-09-16', '2026-09-22'])
    assert.ok(screen.getByText('7 days'))
    assert.equal(apply().getAttribute('aria-disabled'), null)
  })

  test('Reset tells the page and lets the host close; without onReset there is no Reset', () => {
    const state = setup()
    fireEvent.click(chip('Yesterday'))
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))

    assert.equal(state.resets, 1)
    assert.equal(state.dones, 1)
    assert.deepEqual(state.applied, [], 'Reset applies nothing itself')

    cleanup()
    setup({ onReset: undefined })
    assert.ok(screen.queryByRole('button', { name: 'Reset' }) === null)
  })

  test('follows the applied period when the page changes it from outside', () => {
    const state = setup()
    fireEvent.click(chip('Last month'))

    state.rerender(
      <DateRangePanel presets={PRESETS} appliedPreset="yesterday" today={TODAY} onApply={() => {}} onReset={() => {}} />,
    )

    assert.deepEqual(pressed(), ['Yesterday'])
    assert.equal(shownCalendarMonth(state.root), '2026-09')
  })

  test('bounds disable the days outside them and any quick range that leaves them', () => {
    const state = setup({ min: '2026-09-01', max: TODAY })

    assert.equal((chip('Last month') as HTMLButtonElement).disabled, true, 'August is before the earliest day')
    assert.equal((chip('Last week') as HTMLButtonElement).disabled, false)
    assert.equal((state.root.querySelector('[data-day="2026-09-23"]') as HTMLButtonElement).disabled, true)
    assert.equal((state.root.querySelector('[data-day="2026-09-22"]') as HTMLButtonElement).disabled, false)
  })

  test('the Today chip is the only control named Today', () => {
    setup()
    assert.equal(screen.getAllByRole('button', { name: 'Today' }).length, 1)
  })
})

describe('DateRangePanel tap targets', () => {
  test('on touch, Reset and Apply are as tall as a control; on a desktop they stay small', () => {
    const css = readFileSync(join(__dirname, 'DateRangePanel.module.css'), 'utf8')
    assert.match(css, /@media \(max-width: 1023px\), \(pointer: coarse\)\s*\{[^}]*\.action\s*\{[^}]*min-height:\s*var\(--ctl\)/s)
    setup()
    for (const name of ['Reset', 'Apply']) assert.ok(screen.getByRole('button', { name }).classList.contains(styles.action), name)
  })
})
