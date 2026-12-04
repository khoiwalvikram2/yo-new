import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, test, vi } from 'vitest'
import { FormBar } from './FormBar'

const gaps = (onJump = vi.fn()) => [
  { label: 'name it', onJump },
  { label: 'pick a date', onJump: vi.fn() },
]
const base = { submitLabel: 'Create', onSubmit: vi.fn(), onCancel: vi.fn() }

describe('FormBar', () => {
  test('says how many things are left and names the next one', () => {
    render(<FormBar {...base} remaining={gaps()} />)
    assert.ok(screen.getByText('2 things left'))
    assert.ok(screen.getByText('Next: name it'))
  })

  test('the main button is disabled until nothing is left', () => {
    const { rerender } = render(<FormBar {...base} remaining={gaps()} />)
    assert.equal((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled, true)
    rerender(<FormBar {...base} remaining={[]} />)
    assert.equal((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled, false)
  })

  test('the message jumps to the first gap', () => {
    const jump = vi.fn()
    render(<FormBar {...base} remaining={gaps(jump)} />)
    fireEvent.click(screen.getByText('2 things left'))
    assert.equal(jump.mock.calls.length, 1)
  })

  test('with nothing left it says "Ready to save"', () => {
    render(<FormBar {...base} remaining={[]} />)
    assert.ok(screen.getByText('Ready to save'))
  })

  test('Cancel and the main button call their handlers', () => {
    const onCancel = vi.fn()
    const onSubmit = vi.fn()
    render(<FormBar {...base} onCancel={onCancel} onSubmit={onSubmit} remaining={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    assert.equal(onCancel.mock.calls.length, 1)
    assert.equal(onSubmit.mock.calls.length, 1)
  })
})
