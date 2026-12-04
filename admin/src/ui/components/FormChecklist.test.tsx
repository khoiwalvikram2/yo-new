import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, test, vi } from 'vitest'
import { FormChecklist } from './FormChecklist'

describe('FormChecklist', () => {
  const items = (onJump = vi.fn()) => [
    { label: 'Name', done: false, onJump },
    { label: 'Date', done: true, onJump: vi.fn() },
    { label: 'Odds', done: false, onJump: vi.fn() },
    { label: 'Limits', done: true, onJump: vi.fn() },
    { label: 'Rules', done: false, onJump: vi.fn() },
  ]

  test('sums up progress', () => {
    render(<FormChecklist title="Before you save" items={items()} />)
    assert.ok(screen.getByText('2 of 5 done'))
    assert.ok(screen.getByText('Before you save'))
  })

  test('an unfinished item jumps to its field', () => {
    const jump = vi.fn()
    render(<FormChecklist title="Before you save" items={items(jump)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Name' }))
    assert.equal(jump.mock.calls.length, 1)
  })

  test('a finished item is not a button', () => {
    render(<FormChecklist title="Before you save" items={items()} />)
    assert.equal(screen.queryByRole('button', { name: 'Date' }), null)
  })
})
