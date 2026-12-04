import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { useChartNav } from './useChartNav'

function Probe({ pick = () => 2 }: { pick?: () => number }) {
  const { sel, shown, handlers } = useChartNav({ count: 5, fallback: 4, pick })
  return <div data-testid="chart" {...handlers}>{`${sel ?? 'none'} ${shown}`}</div>
}

const chart = () => screen.getByTestId('chart')
const key = (k: string) => fireEvent.keyDown(chart(), { key: k })

describe('useChartNav', () => {
  test('the chart can be reached with the keyboard', () => {
    render(<Probe />)
    assert.equal(chart().tabIndex, 0)
  })

  test('arrow keys step from the fallback and stay in range', () => {
    render(<Probe />)
    key('ArrowRight')
    assert.equal(chart().textContent, '4 4')
    key('ArrowLeft')
    key('ArrowLeft')
    assert.equal(chart().textContent, '2 2')
    for (let i = 0; i < 4; i++) key('ArrowLeft')
    assert.equal(chart().textContent, '0 0')
  })

  test('Escape and blur go back to the fallback', () => {
    render(<Probe />)
    key('ArrowLeft')
    key('Escape')
    assert.equal(chart().textContent, 'none 4')
    key('ArrowLeft')
    fireEvent.blur(chart())
    assert.equal(chart().textContent, 'none 4')
  })

  test('pointer picks the index the pick function returns', () => {
    let next = 2
    render(<Probe pick={() => next} />)
    fireEvent.pointerDown(chart())
    assert.equal(chart().textContent, '2 2')
    next = 1
    fireEvent.pointerMove(chart())
    assert.equal(chart().textContent, '1 1')
  })

  test('a mouse leaving clears the pick; a finger lifting keeps it readable', () => {
    render(<Probe />)
    fireEvent.pointerDown(chart())
    fireEvent.pointerLeave(chart(), { pointerType: 'touch' })
    assert.equal(chart().textContent, '2 2')
    fireEvent.pointerLeave(chart(), { pointerType: 'mouse' })
    assert.equal(chart().textContent, 'none 4')
  })
})
