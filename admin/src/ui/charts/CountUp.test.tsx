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

  test('a new value mid-count starts from the number on screen', () => {
    reduceMotion(false)
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    const { container, rerender } = render(<CountUp value={100} format={format} />)
    act(() => { vi.advanceTimersByTime(600) })
    rerender(<CountUp value={200} format={format} />)
    act(() => { vi.advanceTimersByTime(250) })
    const mid = container.textContent
    rerender(<CountUp value={300} format={format} />)
    act(() => { vi.advanceTimersByTime(16) })
    assert.equal(container.textContent, mid, 'the first frame of the new count is where the old one stopped')
    act(() => { vi.advanceTimersByTime(200) })
    const v = Number(container.textContent!.slice(1))
    assert.ok(v > Number(mid!.slice(1)) && v < 300, `${v}`)
    act(() => { vi.advanceTimersByTime(400) })
    assert.equal(container.textContent, '₹300')
  })

  test('unmounting mid-count cancels the next frame', () => {
    reduceMotion(false)
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    const { unmount } = render(<CountUp value={100} format={format} />)
    act(() => { vi.advanceTimersByTime(100) })
    assert.ok(vi.getTimerCount() > 0, 'a frame is waiting')
    unmount()
    assert.equal(vi.getTimerCount(), 0)
  })

  test('a bump rises from the number once when the value changes', () => {
    reduceMotion(false)
    const { container, rerender } = render(<CountUp value={100} format={format} bump="+₹50" />)
    assert.ok(!container.textContent!.includes('+₹50'))
    rerender(<CountUp value={150} format={format} bump="+₹50" />)
    assert.ok(container.textContent!.includes('+₹50'))
  })
})
