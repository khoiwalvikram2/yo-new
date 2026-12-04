import assert from 'node:assert/strict'
import type { ReactElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, test } from 'vitest'
import { CheckboxGroup } from './CheckboxGroup'
import { Combobox } from './Combobox'
import { DateField } from './DateField'
import { DateTimeField } from './DateTimeField'
import { Form, FormField } from './Form'
import { MultiSelect } from './MultiSelect'
import { NumberField } from './NumberField'
import { PasswordField } from './PasswordField'
import { RadioGroup } from './RadioGroup'
import { Select } from './Select'
import { Textarea } from './Textarea'
import { TextField } from './TextField'
import { TimeField } from './TimeField'

afterEach(cleanup)

const options = [{ value: 'a', label: 'Apple' }]
const noop = () => {}

// Every field type a form holds, drawn required or not.
const FIELDS: readonly [string, (required: boolean) => ReactElement][] = [
  ['TextField', (required) => <TextField label="Name" value="" onChange={noop} required={required} />],
  ['NumberField', (required) => <NumberField label="Amount" value={null} onChange={noop} required={required} />],
  ['Textarea', (required) => <Textarea label="Remark" value="" onChange={noop} required={required} />],
  ['PasswordField', (required) => <PasswordField label="Password" autoComplete="new-password" value="" onChange={noop} required={required} />],
  ['Combobox', (required) => <Combobox label="Fruit" options={options} required={required} />],
  ['MultiSelect', (required) => <MultiSelect label="Fruits" options={options} defaultValue={[]} required={required} />],
  ['DateTimeField', (required) => <DateTimeField label="Starts" value="" onChange={noop} required={required} />],
  ['TimeField', (required) => <TimeField label="At" required={required} />],
  ['Select', (required) => <Select label="Currency" options={options} value="a" onChange={noop} required={required} />],
  ['DateField', (required) => <DateField label="From" value="" onChange={noop} required={required} />],
  ['RadioGroup', (required) => <RadioGroup label="Type" name="type" value="a" onChange={noop} options={options} required={required} />],
  ['CheckboxGroup', (required) => <CheckboxGroup label="Domains" name="domains" options={options} value={[]} onChange={noop} required={required} />],
  ['FormField', (required) => <FormField label="Schedule" required={required}><span>Body</span></FormField>],
]

describe.each(FIELDS)('%s in a form that marks optional fields', (_, field) => {
  const marked = (required: boolean) => render(<Form aria-label="f" marks="optional">{field(required)}</Form>)

  test('an optional one says "Optional" and shows no asterisk', () => {
    const { container } = marked(false)
    const word = screen.getByText('Optional')
    assert.ok(!container.textContent?.includes('*'))
    // the word describes the control; it is not part of its name
    assert.equal(word.getAttribute('aria-hidden'), 'true')
    assert.ok(word.id && container.querySelector(`[aria-describedby~="${word.id}"]`))
  })

  test('a required one says neither', () => {
    const { container } = marked(true)
    assert.equal(screen.queryByText('Optional'), null)
    assert.ok(!container.textContent?.includes('*'))
  })
})
