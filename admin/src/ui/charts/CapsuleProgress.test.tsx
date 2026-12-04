import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { CapsuleProgress } from './CapsuleProgress'
import styles from './CapsuleProgress.module.css'

const progress = () => <CapsuleProgress label="Requests cleared today" value={118} total={281} capsules={26} />

describe('CapsuleProgress', () => {
  test('fills the share of capsules that matches the value', () => {
    render(progress())
    const capsules = [...screen.getByRole('img').children]
    assert.equal(capsules.length, 26)
    assert.equal(capsules.filter((c) => c.classList.contains(styles.on)).length, 11)
  })

  test('names its percentage for assistive tech', () => {
    render(progress())
    assert.ok(screen.getByRole('img', { name: '42 percent: Requests cleared today' }))
  })

  test('pointing at it shows the value of the total', () => {
    render(progress())
    assert.equal(screen.queryByText('118 of 281'), null)
    fireEvent.pointerEnter(screen.getByRole('img').parentElement!)
    assert.ok(screen.getByText('118 of 281'))
  })
})
