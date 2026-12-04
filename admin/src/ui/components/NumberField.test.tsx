import assert from 'node:assert/strict'
import { createRef, useState, type ComponentProps } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, test, vi } from 'vitest'
import { NumberField } from './NumberField'

function ControlledNumberField(props: Partial<ComponentProps<typeof NumberField>>) {
  const [value, setValue] = useState<number | null>(props.value ?? null)
  return <NumberField label="Amount" {...props} value={value} onChange={setValue} />
}

describe('NumberField', () => {
  test('is a nullable controlled decimal textbox and forwards its native ref', () => {
    const ref = createRef<HTMLInputElement>()
    const changed = vi.fn()
    render(
      <NumberField ref={ref} label="Amount" name="amount" value={null} onChange={changed} required />,
    )

    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    assert.equal(ref.current, input)
    assert.equal(input.type, 'text')
    assert.equal(input.inputMode, 'decimal')
    assert.equal(input.name, 'amount')
    assert.equal(input.value, '')
    assert.equal(input.required, true)
    assert.equal(input.hasAttribute('aria-valuemin'), false)
    assert.equal(input.hasAttribute('aria-valuemax'), false)

    fireEvent.change(input, { target: { value: '12.5' } })
    fireEvent.change(input, { target: { value: '' } })
    assert.deepEqual(changed.mock.calls, [[12.5]])
  })

  test('formats with the requested locale only while blurred', () => {
    render(<ControlledNumberField value={1234567.5} grouping="en-IN" precision={2} />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement

    assert.equal(input.value, '12,34,567.50')
    fireEvent.focus(input)
    assert.equal(input.value, '1234567.50')
    fireEvent.blur(input)
    assert.equal(input.value, '12,34,567.50')
  })

  test('keeps the whole value selected when Tab focus swaps grouped text for digits, so typing replaces it', () => {
    render(<ControlledNumberField value={50000} grouping="en-IN" />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    assert.equal(input.value, '50,000')

    act(() => {
      // What a browser does on Tab: everything is selected as the field takes focus.
      input.setSelectionRange(0, input.value.length)
      input.focus()
    })
    assert.equal(input.value, '50000')
    assert.deepEqual([input.selectionStart, input.selectionEnd], [0, 5], 'not a caret after 50000, where typing appends')
  })

  test('leaves the caret of a click where it landed, and changes nothing for ungrouped text', () => {
    render(
      <>
        <ControlledNumberField label="Grouped" value={50000} grouping="en-IN" />
        <ControlledNumberField label="Plain" value={500} />
      </>,
    )
    const grouped = screen.getByRole('textbox', { name: 'Grouped' }) as HTMLInputElement
    act(() => {
      grouped.setSelectionRange(2, 2)
      grouped.focus()
    })
    assert.equal(grouped.value, '50000')
    assert.notDeepEqual([grouped.selectionStart, grouped.selectionEnd], [0, 5])

    const plain = screen.getByRole('textbox', { name: 'Plain' }) as HTMLInputElement
    act(() => {
      plain.setSelectionRange(0, 3)
      plain.focus()
    })
    assert.equal(plain.value, '500')
    assert.deepEqual([plain.selectionStart, plain.selectionEnd], [0, 3])
  })

  test('keeps transient signs, decimals and trailing decimal text without corrupting the numeric value', () => {
    const changed = vi.fn()
    const { rerender } = render(<NumberField label="Amount" value={8} onChange={changed} />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)

    fireEvent.change(input, { target: { value: '-' } })
    assert.equal(input.value, '-')
    assert.equal(changed.mock.calls.length, 0)

    fireEvent.change(input, { target: { value: '-.' } })
    assert.equal(input.value, '-.')
    assert.equal(changed.mock.calls.length, 0)

    fireEvent.change(input, { target: { value: '1.' } })
    assert.equal(input.value, '1.')
    assert.deepEqual(changed.mock.calls, [[1]])

    rerender(<NumberField label="Amount" value={1} onChange={changed} />)
    assert.equal(input.value, '1.')

    fireEvent.change(input, { target: { value: '1.2.3' } })
    assert.equal(input.value, '1.')
  })

  test('reverts an unfinished transient on blur and accepts an external parent update while focused', () => {
    const changed = vi.fn()
    const { rerender } = render(<NumberField label="Amount" value={20} onChange={changed} precision={1} />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '-' } })
    fireEvent.blur(input)
    assert.equal(input.value, '20.0')
    assert.equal(changed.mock.calls.length, 0)

    fireEvent.focus(input)
    rerender(<NumberField label="Amount" value={42} onChange={changed} precision={1} />)
    assert.equal(input.value, '42.0')
  })

  test('rounds and clamps on blur, states its range in help and announces the adjustment', () => {
    render(
      <ControlledNumberField
        value={5}
        min={0}
        max={10}
        precision={2}
        grouping="en-US"
        help="Before tax."
      />,
    )
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement

    assert.match(screen.getByText(/Before tax/).textContent ?? '', /Allowed range: 0.00 to 10.00/)
    assert.ok(input.getAttribute('aria-describedby'))
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '12.345' } })
    fireEvent.blur(input)

    assert.equal(input.value, '10.00')
    assert.equal(screen.getByRole('status').textContent, 'Value adjusted to 10.00.')
  })

  test('does not round a safe large integer when precision is unspecified', () => {
    const changed = vi.fn()
    render(
      <NumberField
        label="Reference amount"
        value={1_234_567_890_123_456}
        onChange={changed}
      />,
    )
    const input = screen.getByRole('textbox', { name: 'Reference amount' }) as HTMLInputElement

    fireEvent.focus(input)
    fireEvent.blur(input)

    assert.equal(input.value, '1234567890123456')
    assert.equal(changed.mock.calls.length, 0)
  })

  test('steps with Arrow keys, applies Shift x10 and clamps at the boundary', () => {
    render(<ControlledNumberField value={9} min={0} max={10} step={0.2} precision={1} />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)

    fireEvent.keyDown(input, { key: 'ArrowUp' })
    assert.equal(input.value, '9.2')
    fireEvent.keyDown(input, { key: 'ArrowUp', shiftKey: true })
    assert.equal(input.value, '10.0')
    assert.equal(screen.getByRole('status').textContent, 'Value adjusted to 10.0.')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    assert.equal(input.value, '9.8')
  })

  test('renders prefix, suffix and optional accessible stepper controls', () => {
    render(
      <ControlledNumberField value={10} min={0} max={10} prefix="₹" suffix="INR" stepper />,
    )
    const input = screen.getByRole('textbox', { name: 'Amount' })
    assert.match(input.parentElement?.textContent ?? '', /₹/)
    assert.match(input.parentElement?.textContent ?? '', /INR/)
    assert.equal((screen.getByRole('button', { name: 'Increase Amount' }) as HTMLButtonElement).disabled, true)
    assert.equal((screen.getByRole('button', { name: 'Decrease Amount' }) as HTMLButtonElement).disabled, false)
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Amount' }))
    assert.equal((input as HTMLInputElement).value, '9')
  })

  test('an error wins over caller aria-invalid and caller aria-required is otherwise preserved', () => {
    render(
      <NumberField
        label="Amount"
        value={2}
        onChange={() => undefined}
        error=""
        aria-invalid={false}
        aria-required="true"
      />,
    )
    const input = screen.getByRole('textbox', { name: 'Amount' })
    assert.equal(input.getAttribute('aria-invalid'), 'true')
    assert.equal(input.getAttribute('aria-required'), 'true')
  })

  test('in amount mode 1.5L reports 150000 as it is typed and shows 1,50,000 on blur', () => {
    const changed = vi.fn()
    function Host() {
      const [value, setValue] = useState<number | null>(null)
      return <NumberField label="Amount" amount grouping="en-IN" value={value} onChange={(next) => { changed(next); setValue(next) }} />
    }
    render(<Host />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '1.5L' } })
    assert.equal(input.value, '1.5L', 'the typed text stays while the field has focus')
    assert.deepEqual(changed.mock.calls, [[150000]])
    fireEvent.blur(input)
    assert.deepEqual(changed.mock.calls, [[150000]], 'blur does not report it again')
    assert.equal(input.value, '1,50,000')
  })

  test('in amount mode, Enter submits the amount just typed', () => {
    const submitted = vi.fn()
    function Host() {
      const [value, setValue] = useState<number | null>(5000)
      return (
        <form aria-label="Deposit" onSubmit={(event) => { event.preventDefault(); submitted(value) }}>
          <NumberField label="Amount" amount grouping="en-IN" value={value} onChange={setValue} />
        </form>
      )
    }
    render(<Host />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '25k' } })
    // Enter in a text field submits its form without blurring it.
    fireEvent.submit(screen.getByRole('form', { name: 'Deposit' }))
    assert.deepEqual(submitted.mock.calls, [[25000]])
    assert.equal(input.value, '25k')
  })

  test('in amount mode the arrow keys step from the typed text, not the last value', () => {
    const changed = vi.fn()
    function Host({ step }: { step?: number }) {
      const [value, setValue] = useState<number | null>(25000)
      return <NumberField label="Amount" amount step={step} value={value} onChange={(next) => { changed(next); setValue(next) }} />
    }
    const { unmount } = render(<Host />)
    let input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '10k' } })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    assert.equal(changed.mock.calls.at(-1)?.[0], 10001)
    unmount()
    render(<Host step={500} />)
    input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '10k' } })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    assert.equal(changed.mock.calls.at(-1)?.[0], 10500)
  })

  test('in amount mode text that does not read yet reports nothing until blur', () => {
    const changed = vi.fn()
    render(<NumberField label="Amount" amount grouping="en-IN" value={null} onChange={changed} />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '10q' } })
    assert.equal(changed.mock.calls.length, 0)
    assert.equal(screen.queryByRole('alert'), null, 'the error waits for blur')
  })

  test('in amount mode a bad value reports null and shows "Use digits, like 5000, 10k or 1.5L."', () => {
    const changed = vi.fn()
    render(<NumberField label="Amount" amount grouping="en-IN" value={null} error="Required" onChange={changed} />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.blur(input)
    assert.deepEqual(changed.mock.calls, [[null]])
    assert.equal(input.value, 'abc')
    assert.equal(screen.getByRole('alert').textContent, 'Use digits, like 5000, 10k or 1.5L.')
    fireEvent.focus(input)
    assert.equal(input.value, 'abc')
    fireEvent.change(input, { target: { value: '10k' } })
    assert.equal(screen.getByRole('alert').textContent, 'Required')
  })

  test('with Western grouping the example ends "or 1.5m."', () => {
    render(<NumberField label="Amount" amount grouping="en-US" value={null} onChange={() => {}} />)
    const input = screen.getByRole('textbox', { name: 'Amount' })
    fireEvent.change(input, { target: { value: 'x' } })
    fireEvent.blur(input)
    assert.equal(screen.getByRole('alert').textContent, 'Use digits, like 5000, 10k or 1.5m.')
  })

  test('without amount mode a letter is still refused while typing', () => {
    render(<NumberField label="Amount" value={null} onChange={() => {}} />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.change(input, { target: { value: '5k' } })
    assert.equal(input.value, '')
  })

  test('an outside value after an unreadable amount replaces the bad text and clears the error', () => {
    const changed = vi.fn()
    const { rerender } = render(<NumberField label="Amount" amount grouping="en-IN" value={null} onChange={changed} />)
    const input = screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.blur(input)
    assert.deepEqual(changed.mock.calls, [[null]])
    assert.equal(screen.getByRole('alert').textContent, 'Use digits, like 5000, 10k or 1.5L.')
    rerender(<NumberField label="Amount" amount grouping="en-IN" value={5000} onChange={changed} />)
    assert.equal(input.value, '5,000')
    assert.equal(screen.queryByRole('alert'), null)
  })
})
