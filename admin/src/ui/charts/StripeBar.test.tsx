import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { StripeBar } from './StripeBar'
import styles from './StripeBar.module.css'

const PARTS = [
  { name: 'UPI', value: 769400, detail: 'UPI: ₹7,69,400 to 1,203 players' },
  { name: 'IMPS', value: 260600, detail: 'IMPS: ₹2,60,600 to 409 players' },
  { name: 'NEFT', value: 148900, detail: 'NEFT: ₹1,48,900 to 233 players' },
  { name: 'Other', value: 62000 },
]
const parts = () => [...screen.getByRole('img').children] as HTMLElement[]
const dimmed = () => parts().map((p) => p.classList.contains(styles.dim))

describe('StripeBar', () => {
  test('parts are sized by their share', () => {
    render(<StripeBar label="Paid out by method" parts={PARTS} />)
    assert.deepEqual(parts().map((p) => p.style.flexGrow), ['62', '21', '12', '5'])
    assert.equal(screen.getByRole('img').getAttribute('aria-label'), 'UPI 62 percent, IMPS 21 percent, NEFT 12 percent, Other 5 percent')
  })

  test('pointing at a legend item dims the other parts and shows its detail', () => {
    render(<StripeBar label="Paid out by method" parts={PARTS} />)
    const imps = screen.getByRole('button', { name: 'IMPS 21%' })
    fireEvent.pointerEnter(imps)
    assert.deepEqual(dimmed(), [true, false, true, true])
    assert.ok(screen.getByText('IMPS: ₹2,60,600 to 409 players'))
    fireEvent.pointerLeave(imps.parentElement!, { pointerType: 'mouse' })
    assert.deepEqual(dimmed(), [false, false, false, false])
    assert.equal(screen.queryByText('IMPS: ₹2,60,600 to 409 players'), null)
  })

  test('focusing a legend button or pointing at a part does the same', () => {
    render(<StripeBar label="Paid out by method" parts={PARTS} />)
    fireEvent.focus(screen.getByRole('button', { name: 'NEFT 12%' }))
    assert.deepEqual(dimmed(), [true, true, false, true])
    fireEvent.pointerEnter(parts()[0])
    assert.deepEqual(dimmed(), [false, true, true, true])
    assert.ok(screen.getByText('UPI: ₹7,69,400 to 1,203 players'))
  })

  test('a finger lifting off a legend item or a part keeps its detail', () => {
    render(<StripeBar label="Paid out by method" parts={PARTS} />)
    const imps = screen.getByRole('button', { name: 'IMPS 21%' })
    fireEvent.pointerEnter(imps, { pointerType: 'touch' })
    fireEvent.pointerLeave(imps.parentElement!, { pointerType: 'touch' })
    assert.deepEqual(dimmed(), [true, false, true, true])
    fireEvent.pointerEnter(parts()[2], { pointerType: 'touch' })
    fireEvent.pointerLeave(screen.getByRole('img'), { pointerType: 'touch' })
    assert.deepEqual(dimmed(), [true, true, false, true])
    assert.ok(screen.getByText('NEFT: ₹1,48,900 to 233 players'))
  })

  test('only a focused legend item is read out', () => {
    const { container } = render(<StripeBar label="Paid out by method" parts={PARTS} />)
    const live = () => container.querySelector('[aria-live="polite"]')!.textContent
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'IMPS 21%' }), { pointerType: 'mouse' })
    assert.equal(live(), '')
    fireEvent.focus(screen.getByRole('button', { name: 'NEFT 12%' }))
    assert.equal(live(), 'NEFT: ₹1,48,900 to 233 players')
  })
})
