import assert from 'node:assert/strict'
import { cleanup, render, screen } from '@testing-library/react'
import { test } from 'vitest'
import { Combobox } from './Combobox'
import { DateTimeField } from './DateTimeField'
import { Form } from './Form'
import { MultiSelect } from './MultiSelect'
import { TimeField } from './TimeField'

const options = [{ value: 'a', label: 'Apple' }]
const noop = () => {}

test('every field that wraps FieldShell can say "Optional"', () => {
  const fields = [
    <Combobox label="Fruit" options={options} optional />,
    <MultiSelect label="Fruits" options={options} defaultValue={[]} optional />,
    <DateTimeField label="Starts" value="" onChange={noop} optional />,
    <TimeField label="At" optional />,
  ]
  for (const field of fields) {
    render(<Form aria-label="f">{field}</Form>)
    assert.ok(screen.getByText('Optional'))
    cleanup()
  }
})
