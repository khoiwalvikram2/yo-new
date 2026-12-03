import { test, describe, afterEach } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { RadioCards } from './RadioCards'

afterEach(cleanup)

const OPTIONS = [
  { value: 'card', title: 'Card', description: 'Pays at once' },
  { value: 'bank', title: 'Bank transfer', description: 'Pays in a day' },
] as const

describe('RadioCards', () => {
  test('is a radio group named by its label', () => {
    render(<RadioCards label="Type" options={OPTIONS} value="card" onChange={() => {}} />)
    const group = screen.getByRole('radiogroup', { name: 'Type' })
    assert.equal(group.querySelectorAll('input[type="radio"]').length, 2)
  })

  test('choosing a card reports its value', () => {
    const picked: string[] = []
    render(<RadioCards label="Type" options={OPTIONS} value="card" onChange={(v) => picked.push(v)} />)
    fireEvent.click(screen.getByRole('radio', { name: /Bank transfer/ }))
    assert.deepEqual(picked, ['bank'])
  })

  test('the chosen card is checked', () => {
    render(<RadioCards label="Type" options={OPTIONS} value="bank" onChange={() => {}} />)
    assert.equal((screen.getByRole('radio', { name: /Bank transfer/ }) as HTMLInputElement).checked, true)
    assert.equal((screen.getByRole('radio', { name: /Card/ }) as HTMLInputElement).checked, false)
  })

  test('the description is part of the card name and the icon is decorative', () => {
    render(
      <RadioCards
        label="Type"
        options={[{ value: 'a', title: 'A', description: 'About A', icon: <svg data-testid="glyph" /> }]}
        value="a"
        onChange={() => {}}
      />,
    )
    assert.ok(screen.getByRole('radio', { name: /About A/ }))
    assert.equal(screen.getByTestId('glyph').parentElement?.getAttribute('aria-hidden'), 'true')
  })
})
