/**
 * The dashboard's period control (owner's pick, 2026-11-18: option D of the date-range mockups). One button
 * states the applied range and its preset; it opens preset chips, a month calendar and Apply — as a bottom
 * sheet on a phone, as a popover from 640px. Everything inside is staged: the store changes on Apply only.
 *
 * The chips are the four the owner asked for the same day: Today, Yesterday, Last week, Last month.
 *
 * The kit reads the phone media query (usePhonePresentation), so the sheet tests stub it. "Now" is pinned to
 * Tuesday 22 Sep 2026 IST (only Date is faked: floating-ui and the overlay still need real timers), so last
 * week is Mon 14 - Sun 20 Sep and last month is August.
 */
import { test, describe, beforeEach, afterEach, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useDashboardStore } from '@/state/dashboardStore'
import { PHONE_MAX } from '@/ui/components/usePhonePresentation'
import { PeriodSheet } from './PeriodSheet'

const CHIPS = ['Today', 'Yesterday', 'Last week', 'Last month']

const realMatchMedia = window.matchMedia

/** Stubs the media query the kit reads, so the next render is a phone's. */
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

const range = () => useDashboardStore.getState().filters.dateRange

function pressedChips(root: HTMLElement): string[] {
  const group = within(root).getByRole('group', { name: 'Quick ranges' })
  return Array.from(group.querySelectorAll('button[aria-pressed="true"]'), (b) => b.textContent ?? '')
}

function trigger(): HTMLElement {
  return screen.getByRole('button', { name: /^Period:/ })
}

async function openPanel(name: string): Promise<HTMLElement> {
  fireEvent.click(trigger())
  return screen.findByRole('dialog', { name })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-22T10:00:00+05:30'))
  useDashboardStore.getState().resetFilters()
})

afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: realMatchMedia })
})

describe('PeriodSheet trigger', () => {
  test('states the applied range and its preset, and shows no chips until it is opened', () => {
    render(<PeriodSheet />)

    const button = trigger()
    assert.match(button.textContent ?? '', /22 Sep 2026 – 22 Sep 2026/)
    assert.match(button.textContent ?? '', /Today/)
    assert.ok(screen.queryByRole('group', { name: 'Quick ranges' }) === null, 'the chips are behind the button')
  })

  test('names a custom range "Custom"', () => {
    useDashboardStore.getState().setDateRange({
      preset: 'custom',
      dateFrom: '2026-09-09T18:30:00.000Z',
      dateTo: '2026-09-20T18:29:59.999Z',
    })
    render(<PeriodSheet />)

    assert.match(trigger().textContent ?? '', /10 Sep 2026 – 20 Sep 2026/)
    assert.match(trigger().textContent ?? '', /Custom/)
  })

  // A browser that last used the dashboard before the chips changed can still hold one of these.
  test('a saved preset that has no chip any more keeps its name, and no chip is pressed', async () => {
    useDashboardStore.getState().setDateRangePreset('last7days')
    render(<PeriodSheet />)

    assert.match(trigger().textContent ?? '', /16 Sep 2026 – 22 Sep 2026/)
    assert.match(trigger().textContent ?? '', /7D/)
    const dialog = await openPanel('Period')
    assert.deepEqual(pressedChips(dialog), [])
  })
})

describe('PeriodSheet from 640px: a popover', () => {
  test('opens the four presets with the applied one pressed', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    const group = within(dialog).getByRole('group', { name: 'Quick ranges' })
    assert.deepEqual(Array.from(group.querySelectorAll('button'), (b) => b.textContent), CHIPS)
    assert.deepEqual(pressedChips(dialog), ['Today'])
  })

  // The kit calendar's own foot has a "Today" link that picks a day; beside the Today chip it was a second
  // control with the same name and a different result.
  test('the Today chip is the only control named Today', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    assert.equal(within(dialog).getAllByRole('button', { name: 'Today' }).length, 1)
  })

  test('a chip is staged until Apply, which writes the preset and closes', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Last week' }))

    assert.deepEqual(pressedChips(dialog), ['Last week'])
    assert.ok(within(dialog).getByText('14 Sep 2026 – 20 Sep 2026'), 'the summary states the staged range')
    assert.ok(within(dialog).getByText('7 days'))
    assert.equal(range().preset, 'today', 'staged, not applied')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))

    assert.equal(range().preset, 'lastWeek')
    assert.equal(range().dateFrom, '2026-09-13T18:30:00.000Z')
    assert.equal(range().dateTo, '2026-09-20T18:29:59.999Z')
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the popover closed'))
    assert.match(trigger().textContent ?? '', /Last week/)
  })

  test('two days picked on the calendar apply as a custom range of whole IST days', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    fireEvent.click(within(dialog).getByRole('button', { name: '10 September 2026' }))
    assert.ok(within(dialog).getByText('Pick the end date'), 'one day picked: it asks for the other')
    fireEvent.click(within(dialog).getByRole('button', { name: '20 September 2026' }))

    assert.deepEqual(pressedChips(dialog), [], 'no preset is this range')
    assert.ok(within(dialog).getByText('10 Sep 2026 – 20 Sep 2026'))
    assert.ok(within(dialog).getByText('11 days'))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))

    assert.equal(range().preset, 'custom')
    assert.equal(range().dateFrom, '2026-09-09T18:30:00.000Z')
    assert.equal(range().dateTo, '2026-09-20T18:29:59.999Z')
    assert.match(trigger().textContent ?? '', /Custom/)
  })

  test('the end picked before the start swaps the two', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    fireEvent.click(within(dialog).getByRole('button', { name: '20 September 2026' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '10 September 2026' }))

    assert.ok(within(dialog).getByText('10 Sep 2026 – 20 Sep 2026'))
  })

  test('a picked range that is a preset lights its chip and applies as that preset', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    fireEvent.click(within(dialog).getByRole('button', { name: '14 September 2026' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '20 September 2026' }))

    assert.deepEqual(pressedChips(dialog), ['Last week'])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    assert.equal(range().preset, 'lastWeek', 'a relative preset, so it keeps following the clock')
  })

  // 7D is still a preset the store knows, but it is not offered: seven days ending today are just dates.
  test('a picked range that matches only a retired preset applies as a custom range', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    fireEvent.click(within(dialog).getByRole('button', { name: '16 September 2026' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '22 September 2026, today' }))

    assert.deepEqual(pressedChips(dialog), [])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    assert.equal(range().preset, 'custom')
  })

  test('one day picked and applied is that single day', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    fireEvent.click(within(dialog).getByRole('button', { name: '10 September 2026' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))

    assert.equal(range().preset, 'custom')
    assert.equal(range().dateFrom, '2026-09-09T18:30:00.000Z')
    assert.equal(range().dateTo, '2026-09-10T18:29:59.999Z')
  })

  test('days after today cannot be picked', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')

    const tomorrow = within(dialog).getByRole('button', { name: '23 September 2026' }) as HTMLButtonElement
    assert.equal(tomorrow.disabled, true)
  })

  test('closing without Apply throws the staging away', async () => {
    render(<PeriodSheet />)
    const dialog = await openPanel('Period')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yesterday' }))

    fireEvent.click(trigger())
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the popover closed'))
    assert.equal(range().preset, 'today')

    const reopened = await openPanel('Period')
    assert.deepEqual(pressedChips(reopened), ['Today'])
  })
})

describe('PeriodSheet below 640px: a bottom sheet', () => {
  test('opens a modal sheet titled "Select dates" with the same chips, and Apply writes and closes it', async () => {
    mockPhone()
    render(<PeriodSheet />)
    const sheet = await openPanel('Select dates')

    assert.equal(sheet.getAttribute('aria-modal'), 'true')
    const group = within(sheet).getByRole('group', { name: 'Quick ranges' })
    assert.deepEqual(Array.from(group.querySelectorAll('button'), (b) => b.textContent), CHIPS)

    fireEvent.click(within(sheet).getByRole('button', { name: 'Last month' }))
    assert.ok(within(sheet).getByText('01 Aug 2026 – 31 Aug 2026'))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Apply' }))

    assert.equal(range().preset, 'lastMonth')
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the sheet closed'))
  })

  test('Done applies the staged period and closes; Escape leaves the applied period alone', async () => {
    mockPhone()
    render(<PeriodSheet />)
    let sheet = await openPanel('Select dates')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Last week' }))
    fireEvent.keyDown(sheet, { key: 'Escape' })
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the sheet closed'))
    assert.equal(range().preset, 'today')

    sheet = await openPanel('Select dates')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Last week' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))

    assert.equal(range().preset, 'lastWeek')
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the sheet closed'))
  })
})
