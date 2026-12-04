import { test, describe, afterEach } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Slider } from './Slider'

afterEach(cleanup)

describe('Slider', () => {
  test('reports a number', () => {
    const got: number[] = []
    render(<Slider label="Limit" value={20} onChange={(v) => got.push(v)} />)
    fireEvent.change(screen.getByRole('slider', { name: 'Limit' }), { target: { value: '40' } })
    assert.deepEqual(got, [40])
  })

  test('announces a formatted value', () => {
    render(<Slider label="Limit" value={60} onChange={() => {}} format={(v) => `${v}%`} />)
    assert.equal(screen.getByRole('slider', { name: 'Limit' }).getAttribute('aria-valuetext'), '60%')
  })

  test('shows the formatted value beside the label', () => {
    render(<Slider label="Limit" value={60} onChange={() => {}} format={(v) => `${v}%`} />)
    assert.equal(screen.getByText('60%').tagName, 'OUTPUT')
  })

  test('passes min, max and step to the range input', () => {
    render(<Slider label="Limit" value={5} onChange={() => {}} min={5} max={50} step={5} />)
    const input = screen.getByRole('slider', { name: 'Limit' })
    assert.deepEqual(['min', 'max', 'step'].map((a) => input.getAttribute(a)), ['5', '50', '5'])
  })
})
