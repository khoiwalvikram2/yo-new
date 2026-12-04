import { test, describe, afterEach } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, render, screen } from '@testing-library/react'
import { AgeBar, ageLevel } from './AgeBar'
import styles from './AgeBar.module.css'

afterEach(cleanup)

describe('AgeBar', () => {
  test('age levels against a 60 minute target', () => {
    assert.equal(ageLevel(11, 60), 'fresh')
    assert.equal(ageLevel(15, 60), 'warm')
    assert.equal(ageLevel(40, 60), 'warm')
    assert.equal(ageLevel(44, 60), 'hot')
  })

  test('levels follow a different target', () => {
    assert.equal(ageLevel(9, 30), 'warm')
    assert.equal(ageLevel(21, 30), 'hot')
  })

  test('says the age against the target', () => {
    render(<AgeBar minutes={44} />)
    const bar = screen.getByRole('img')
    assert.equal(bar.title, '44 of the 60 minute target')
    assert.equal(bar.getAttribute('aria-label'), '44 of the 60 minute target')
  })

  test('says a computed age in whole minutes', () => {
    render(<AgeBar minutes={37.456} />)
    assert.equal(screen.getByRole('img').getAttribute('aria-label'), '37 of the 60 minute target')
  })

  test('a fresh request shows no bar', () => {
    const { container } = render(<AgeBar minutes={5} />)
    assert.equal(container.firstChild, null)
  })

  test('minutes that are not a number count as fresh', () => {
    assert.equal(ageLevel(NaN, 60), 'fresh')
    const { container } = render(<AgeBar minutes={NaN} />)
    assert.equal(container.firstChild, null)
  })

  test('warm is yellow, hot is red, and the fill follows the age', () => {
    const { container, rerender } = render(<AgeBar minutes={30} />)
    let fill = container.querySelector('span span') as HTMLElement
    assert.ok(fill.classList.contains(styles.warm))
    assert.equal(fill.style.width, '50%')
    rerender(<AgeBar minutes={48} />)
    fill = container.querySelector('span span') as HTMLElement
    assert.ok(fill.classList.contains(styles.hot))
    assert.equal(fill.style.width, '80%')
  })

  test('an overdue request is full', () => {
    const { container } = render(<AgeBar minutes={200} target={60} />)
    assert.equal((container.querySelector('span span') as HTMLElement).style.width, '100%')
  })
})
