/**
 * The reports' period control is the kit's period field wired to the reports' own contract:
 * onChange(dateFrom, dateTo, preset) in IST days. What this file owns is that wiring: All time, Today and
 * Yesterday go out as the reports' presets, resolved on the IST clock; Last week, Last month and a range
 * picked on the calendar go out as a custom range of days.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { FilterSheetContext } from '@/ui/components/filterSheetContext'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
import { ReportingPeriodFilter } from './ReportingPeriodFilter'
import type { ReportingDatePreset } from '../reportingDateFilter'

type Change = [string, string, ReportingDatePreset]

/* 2026-10-06T18:30:00.000Z is midnight starting Wed 7 Oct in IST; one millisecond earlier is still 6 Oct. */
const IST_7_OCT = '2026-10-06T18:30:00.000Z'
const IST_6_OCT_LAST_MS = '2026-10-06T18:29:59.999Z'

function at(instant: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(instant))
}

afterEach(() => {
  vi.useRealTimers()
})

function setup(props: Partial<ComponentProps<typeof ReportingPeriodFilter>> = {}) {
  const changes: Change[] = []
  const view = render(
    <ReportingPeriodFilter
      dateFrom="2000-01-01"
      dateTo="2026-10-07"
      preset="allTime"
      onChange={(from, to, preset) => changes.push([from, to, preset])}
      {...props}
    />,
  )
  return { changes, ...view }
}

const pill = () => screen.getByRole('button', { name: /^Period:/ })

async function openPanel() {
  fireEvent.click(pill())
  return screen.findByRole('dialog', { name: 'Period' })
}

const chipsIn = (dialog: HTMLElement) => within(within(dialog).getByRole('group', { name: 'Quick ranges' }))
const pressedIn = (dialog: HTMLElement) =>
  chipsIn(dialog)
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent)

/** Opens the panel, presses one chip and Apply, and waits for the panel to close. */
async function applyChip(name: string) {
  const dialog = await openPanel()
  fireEvent.click(chipsIn(dialog).getByRole('button', { name }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
  await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the panel closed'))
}

describe('ReportingPeriodFilter', () => {
  test('is one button stating the applied period, on kit controls only', async () => {
    at(IST_7_OCT)
    const { container } = setup()
    assert.ok(screen.getByRole('button', { name: 'Period: All time' }))
    assert.equal(pill().getAttribute('aria-haspopup'), 'dialog')
    assert.equal(screen.getAllByRole('button').length, 1, 'no rail of preset buttons beside it')
    assert.ok(container.querySelector('[class^="ant-"], [class*=" ant-"]') === null)
    assert.ok(container.querySelector('select') === null)

    const dialog = await openPanel()
    assert.deepEqual(
      chipsIn(dialog).getAllByRole('button').map((button) => button.textContent),
      ['All time', 'Today', 'Yesterday', 'Last week', 'Last month'],
    )
    assert.deepEqual(pressedIn(dialog), ['All time'])
  })

  test('All time, Today and Yesterday apply the reports\' own presets on their IST ranges', async () => {
    at(IST_7_OCT)
    const { changes } = setup()
    await applyChip('Today')
    await applyChip('Yesterday')
    await applyChip('All time')
    assert.deepEqual(changes, [
      ['2026-10-07', '2026-10-07', 'today'],
      ['2026-10-06', '2026-10-06', 'yesterday'],
      ['2000-01-01', '2026-10-07', 'allTime'],
    ])
  })

  test('"today" is the IST day, one millisecond before IST midnight included', async () => {
    at(IST_6_OCT_LAST_MS)
    const { changes } = setup()
    await applyChip('Today')
    await applyChip('Yesterday')
    assert.deepEqual(changes, [
      ['2026-10-06', '2026-10-06', 'today'],
      ['2026-10-05', '2026-10-05', 'yesterday'],
    ])
  })

  test('Last week and Last month reach the report as a custom range of days', async () => {
    at(IST_7_OCT)
    const { changes } = setup()
    await applyChip('Last week')
    await applyChip('Last month')
    assert.deepEqual(changes, [
      // Wed 7 Oct is in the week of Mon 5 Oct, so last week is Mon 28 Sep - Sun 4 Oct
      ['2026-09-28', '2026-10-04', 'custom'],
      ['2026-09-01', '2026-09-30', 'custom'],
    ])
  })

  test('a controlled preset decides what the button states', () => {
    at(IST_7_OCT)
    const { rerender } = setup()

    rerender(
      <ReportingPeriodFilter dateFrom="2026-10-07" dateTo="2026-10-07" preset="today" onChange={() => {}} />,
    )
    assert.ok(screen.getByRole('button', { name: 'Period: 07 Oct 2026 – 07 Oct 2026, Today' }))

    rerender(
      <ReportingPeriodFilter dateFrom="2026-09-07" dateTo="2026-10-07" preset="custom" onChange={() => {}} />,
    )
    assert.ok(screen.getByRole('button', { name: 'Period: 07 Sep 2026 – 07 Oct 2026, Custom' }))

    rerender(
      <ReportingPeriodFilter dateFrom="2026-09-28" dateTo="2026-10-04" preset="custom" onChange={() => {}} />,
    )
    assert.ok(screen.getByRole('button', { name: 'Period: 28 Sep 2026 – 04 Oct 2026, Last week' }))
  })

  test('a controlled filter states what its owner applied, not what was last chosen', async () => {
    at(IST_7_OCT)
    setup()
    await applyChip('Today')
    assert.ok(screen.getByRole('button', { name: 'Period: All time' }), 'the owner has not applied it yet')
  })

  test('without a preset prop it keeps its own, starting on All time', async () => {
    at(IST_7_OCT)
    const { changes } = setup({ preset: undefined })
    assert.ok(screen.getByRole('button', { name: 'Period: All time' }))
    await applyChip('Yesterday')
    assert.ok(screen.getByRole('button', { name: 'Period: 06 Oct 2026 – 06 Oct 2026, Yesterday' }))
    assert.deepEqual(changes, [['2026-10-06', '2026-10-06', 'yesterday']])
  })

  test('a range picked on the calendar applies its days as they are, on Apply only', async () => {
    at(IST_7_OCT)
    const { changes } = setup()
    const trigger = pill()
    trigger.focus()
    const dialog = await openPanel()

    pickCalendarRange(dialog, '2026-09-01', '2026-09-18')
    assert.deepEqual(changes, [], 'nothing applies until Apply')
    assert.ok(within(dialog).getByText('01 Sep 2026 – 18 Sep 2026'))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))

    assert.deepEqual(changes, [['2026-09-01', '2026-09-18', 'custom']])
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the panel closed'))
    await waitFor(() => assert.ok(document.activeElement === trigger, 'focus is back on the button'))
  })

  test('an applied custom range opens staged in the panel', async () => {
    at(IST_7_OCT)
    setup({ preset: 'custom', dateFrom: '2026-08-01', dateTo: '2026-08-31' })
    const dialog = await openPanel()

    assert.deepEqual(
      Array.from(dialog.querySelectorAll('[data-day][aria-pressed="true"]'), (day) => (day as HTMLElement).dataset.day),
      ['2026-08-01', '2026-08-31'],
    )
    assert.ok(within(dialog).getByText('01 Aug 2026 – 31 Aug 2026'))
    assert.ok(within(dialog).getByText('31 days'))
  })

  test('Reset returns to All time', async () => {
    at(IST_7_OCT)
    const { changes } = setup({ preset: 'today', dateFrom: '2026-10-07', dateTo: '2026-10-07' })
    const dialog = await openPanel()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset' }))
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the panel closed'))

    assert.deepEqual(changes, [['2000-01-01', '2026-10-07', 'allTime']])
  })

  test('unusable days fall back to the preset name on the button', () => {
    at(IST_7_OCT)
    setup({ preset: 'custom', dateFrom: '', dateTo: '' })
    assert.ok(screen.getByRole('button', { name: 'Period: Custom' }))
  })

  test('in the FilterBar\'s folded Filters sheet it is the same one button and panel', async () => {
    at(IST_7_OCT)
    const changes: Change[] = []
    render(
      <FilterSheetContext.Provider value={true}>
        <ReportingPeriodFilter dateFrom="2000-01-01" dateTo="2026-10-07" preset="allTime"
          onChange={(from, to, preset) => changes.push([from, to, preset])} />
      </FilterSheetContext.Provider>,
    )
    assert.ok(screen.getByRole('button', { name: 'Period: All time' }))
    await applyChip('Yesterday')
    assert.deepEqual(changes, [['2026-10-06', '2026-10-06', 'yesterday']])
  })
})
