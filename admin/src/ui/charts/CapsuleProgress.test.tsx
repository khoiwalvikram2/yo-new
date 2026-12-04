import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { CapsuleProgress } from './CapsuleProgress'
import styles from './CapsuleProgress.module.css'

const progress = () => <CapsuleProgress label="Requests cleared today" value={118} total={281} capsules={26} />
const area = () => screen.getByRole('img').parentElement!

describe('CapsuleProgress', () => {
  test('fills the share of capsules that matches the value', () => {
    render(progress())
    const capsules = [...screen.getByRole('img').children]
    assert.equal(capsules.length, 26)
    assert.equal(capsules.filter((c) => c.classList.contains(styles.on)).length, 11)
  })

  test('names its percentage and its count for assistive tech', () => {
    render(progress())
    assert.ok(screen.getByRole('img', { name: '42 percent: Requests cleared today, 118 of 281' }))
  })

  test('pointing at it with a mouse shows the value of the total, leaving hides it', () => {
    render(progress())
    assert.equal(screen.queryByText('118 of 281'), null)
    fireEvent.pointerEnter(area(), { pointerType: 'mouse' })
    assert.ok(screen.getByText('118 of 281'))
    fireEvent.pointerLeave(area(), { pointerType: 'mouse' })
    assert.equal(screen.queryByText('118 of 281'), null)
  })

  test('a tap shows the label until a second tap; the finger lifting keeps it', () => {
    render(progress())
    fireEvent.pointerEnter(area(), { pointerType: 'touch' })
    fireEvent.pointerDown(area(), { pointerType: 'touch' })
    fireEvent.pointerLeave(area(), { pointerType: 'touch' })
    assert.ok(screen.getByText('118 of 281'))
    fireEvent.pointerDown(area(), { pointerType: 'touch' })
    assert.equal(screen.queryByText('118 of 281'), null)
  })

  test('groups the digits the Indian way unless given a format', () => {
    const { unmount } = render(<CapsuleProgress label="Paid" value={118000} total={281000} />)
    assert.ok(screen.getByRole('img', { name: '42 percent: Paid, 1,18,000 of 2,81,000' }))
    unmount()
    render(<CapsuleProgress label="Paid" value={118000} total={281000} format={(v) => v.toLocaleString('en-US')} />)
    assert.ok(screen.getByRole('img', { name: '42 percent: Paid, 118,000 of 281,000' }))
  })

  test.each([NaN, Infinity, -Infinity])('a value of %s draws empty and says no number', (value) => {
    const { container } = render(<CapsuleProgress label="Paid" value={value} total={281} capsules={26} />)
    assert.equal(container.querySelectorAll(`.${styles.on}`).length, 0)
    assert.ok(screen.getByRole('img', { name: '0 percent: Paid, \u2014 of 281' }))
    assert.ok(!container.innerHTML.includes('NaN') && !container.innerHTML.includes('Infinity'))
  })
})
