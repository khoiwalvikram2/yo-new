import { test, describe, afterEach, vi } from 'vitest'
import assert from 'node:assert/strict'
import { act, render } from '@testing-library/react'
import { CountUp } from './CountUp'

const realMatchMedia = window.matchMedia
const reduceMotion = (on: boolean) =>
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: on && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  })

afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: realMatchMedia })
})

const format = (v: number) => `₹${Math.round(v)}`

describe('CountUp', () => {
  test('under reduced motion it shows the new value at once', () => {
    reduceMotion(true)
    const { container, rerender } = render(<CountUp value={100} format={format} />)
    assert.equal(container.textContent, '₹100')
    rerender(<CountUp value={250} format={format} bump="+₹150" />)
    assert.equal(container.textContent, '₹250')
  })

  test('otherwise it counts from its previous value to the new one', () => {
    reduceMotion(false)
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    const { container, rerender } = render(<CountUp value={100} format={format} />)
    act(() => { vi.advanceTimersByTime(600) })
    assert.equal(container.textContent, '₹100')
    rerender(<CountUp value={200} format={format} />)
    assert.equal(container.textContent, '₹100')
    act(() => { vi.advanceTimersByTime(250) })
    const mid = Number(container.textContent!.slice(1))
    assert.ok(mid > 100 && mid < 200, `${mid}`)
    act(() => { vi.advanceTimersByTime(400) })
    assert.equal(container.textContent, '₹200')
  })

  test('a bump rises from the number once when the value changes', () => {
    reduceMotion(false)
    const { container, rerender } = render(<CountUp value={100} format={format} bump="+₹50" />)
    assert.ok(!container.textContent!.includes('+₹50'))
    rerender(<CountUp value={150} format={format} bump="+₹50" />)
    assert.ok(container.textContent!.includes('+₹50'))
  })
})
