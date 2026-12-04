import { test, describe, afterEach, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Disclosure } from './Disclosure'

afterEach(cleanup)

describe('Disclosure', () => {
  test('starts closed and opens on click', () => {
    render(<Disclosure title="Details">Hidden words</Disclosure>)
    const button = screen.getByRole('button', { name: /Details/ })
    assert.equal(button.getAttribute('aria-expanded'), 'false')
    const region = document.getElementById(button.getAttribute('aria-controls') as string) as HTMLElement
    assert.ok(region.hidden)
    fireEvent.click(button)
    assert.equal(button.getAttribute('aria-expanded'), 'true')
    assert.ok(!region.hidden)
    assert.equal(region.textContent, 'Hidden words')
  })

  test('can start open and closes again', () => {
    render(<Disclosure title="Details" defaultOpen>Body</Disclosure>)
    const button = screen.getByRole('button')
    assert.equal(button.getAttribute('aria-expanded'), 'true')
    fireEvent.click(button)
    assert.equal(button.getAttribute('aria-expanded'), 'false')
  })

  test('reports each toggle and shows the summary', () => {
    const onToggle = vi.fn()
    render(<Disclosure title="Details" summary="3 notes" onToggle={onToggle}>Body</Disclosure>)
    assert.ok(screen.getByText('3 notes'))
    fireEvent.click(screen.getByRole('button'))
    fireEvent.click(screen.getByRole('button'))
    assert.deepEqual(onToggle.mock.calls, [[true], [false]])
  })
})
