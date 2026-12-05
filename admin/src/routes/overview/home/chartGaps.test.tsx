/**
 * A Details-tab chart reads its own window (the KPI sparklines' 14 days, the Revenue bars' days, weeks or months),
 * which the page does not know. It reports what that answer leaves out (whitelabels, and parts it could not read)
 * to the page, so the tab's one line names it, and takes it back when it unmounts.
 */
import { afterEach, describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { useState } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { ChartGapsContext, useChartGaps, useReportChartGaps, type Gaps } from './chartGaps'

afterEach(cleanup)

function Chart({ answer }: { answer?: Gaps | null }) {
  useReportChartGaps(answer)
  return null
}

let seen: Gaps[] = []
let show: (charts: Array<Gaps | null | undefined>) => void = () => {}

function Page({ initial }: { initial: Array<Gaps | null | undefined> }) {
  const charts = useChartGaps()
  const [answers, setAnswers] = useState(initial)
  seen = charts.gaps
  show = setAnswers
  return (
    <ChartGapsContext.Provider value={charts.report}>
      {answers.map((answer, index) => <Chart key={index} answer={answer} />)}
    </ChartGapsContext.Provider>
  )
}

describe('chart gaps', () => {
  test('each mounted chart\'s answer reaches the page; an answer that leaves nothing out adds nothing', () => {
    render(<Page initial={[{ leftOut: ['Royal Bet'], unread: [] }, { leftOut: [], unread: ['Bonus'] }, { leftOut: [], unread: [] }, undefined]} />)
    assert.deepEqual(seen, [{ leftOut: ['Royal Bet'], unread: [] }, { leftOut: [], unread: ['Bonus'] }])
  })

  test('a new answer replaces the chart\'s old one, and an unmounted chart takes its back', () => {
    render(<Page initial={[{ leftOut: ['Royal Bet'], unread: [] }]} />)
    act(() => show([{ leftOut: [], unread: ['Commission'] }]))
    assert.deepEqual(seen, [{ leftOut: [], unread: ['Commission'] }])
    act(() => show([]))
    assert.deepEqual(seen, [])
  })

  test('a chart outside a page reports to no one, and does not fail', () => {
    const view = render(<Chart answer={{ leftOut: ['Royal Bet'], unread: ['Bonus'] }} />)
    assert.equal(view.container.childElementCount, 0)
  })
})
