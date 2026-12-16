/**
 * Badge renders nothing at 0 so a consumer can mount it unconditionally (Rail, panel rows, the
 * notification bell), and its two tones are selected by class name only: the kit sets no position
 * or box-shadow so callers layer those on for the rail ring and the bell dot (S "Component kit").
 */
import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Badge } from './Badge'
import styles from './Badge.module.css'

describe('Badge', () => {
  test('renders nothing at 0', () => {
    const { container } = render(<Badge count={0} />)
    assert.equal(container.firstChild, null)
  })

  test('renders nothing for a negative count', () => {
    const { container } = render(<Badge count={-1} />)
    assert.equal(container.firstChild, null)
  })

  test('renders the count as text', () => {
    const { getByText } = render(<Badge count={5} />)
    assert.ok(getByText('5'))
  })

  test('renders 99+ above the default max', () => {
    const { getByText } = render(<Badge count={140} />)
    assert.ok(getByText('99+'))
  })

  test('renders a custom max', () => {
    const { getByText } = render(<Badge count={12} max={9} />)
    assert.ok(getByText('9+'))
  })

  test('defaults to the soft tone', () => {
    const { getByText } = render(<Badge count={3} />)
    assert.ok(getByText('3').className.includes(styles.soft))
  })

  test('applies the solid tone', () => {
    const { getByText } = render(<Badge count={3} tone="solid" />)
    assert.ok(getByText('3').className.includes(styles.solid))
  })

  test('forwards className and other span props', () => {
    const { getByText } = render(
      <Badge count={3} className="extra" aria-hidden="true" data-testid="badge" />,
    )
    const el = getByText('3')
    assert.ok(el.className.includes('extra'))
    assert.ok(el.className.includes(styles.badge))
    assert.equal(el.getAttribute('aria-hidden'), 'true')
    assert.equal(el.getAttribute('data-testid'), 'badge')
  })
})

/**
 * The label form names what something is (a type, role, method, tier, tag), where StatusPill says what state it
 * is in. It is a quiet grey capsule, with an optional decorative glyph, as tall as a StatusPill so the two sit on one line.
 */
describe('Badge label', () => {
  test('renders the label as its only content, with no icon', () => {
    const { getByText } = render(<Badge label="UPI" />)
    const el = getByText('UPI')
    assert.equal(el.textContent, 'UPI')
    assert.equal(el.querySelector('svg') === null, true)
  })

  test('an icon leads the label, hidden from assistive tech; the name stays the text', () => {
    const el = render(<Badge label="Gold" icon={<svg data-testid="crown" />} />).getByText('Gold')
    const glyph = el.querySelector('[aria-hidden="true"]')
    assert.equal(glyph?.querySelector('[data-testid="crown"]') !== null, true)
    assert.equal(el.firstElementChild === glyph, true)
    assert.equal(el.textContent, 'Gold')
  })

  test('takes the label class, never a count tone', () => {
    const el = render(<Badge label="VIP" />).getByText('VIP')
    assert.ok(el.className.includes(styles.label))
    assert.equal(el.className.includes(styles.badge), false)
    assert.equal(el.className.includes(styles.soft), false)
    assert.equal(el.className.includes(styles.solid), false)
  })

  test('shows mixed text exactly as given', () => {
    const tier = 'Gold'
    const el = render(<Badge label={<>Current: {tier}</>} />).container.firstElementChild
    assert.equal(el?.textContent, 'Current: Gold')
  })

  test('a 0 is text in a label, not an empty count', () => {
    const { getByText } = render(<Badge label={0} />)
    assert.ok(getByText('0'))
  })

  test('renders nothing for an empty label', () => {
    for (const label of ['', null, undefined, false]) {
      const { container, unmount } = render(<Badge label={label} />)
      assert.equal(container.firstChild === null, true, `label ${String(label)}`)
      unmount()
    }
  })

  test('forwards className, title and other span props', () => {
    const el = render(<Badge label="New" className="extra" title="Why" aria-hidden="true" />).getByText('New')
    assert.ok(el.className.includes('extra'))
    assert.equal(el.getAttribute('title'), 'Why')
    assert.equal(el.getAttribute('aria-hidden'), 'true')
  })

  test('a badge is either a count or a label, never both', () => {
    // @ts-expect-error a count badge takes no label
    render(<Badge count={2} label="x" />)
    // @ts-expect-error a label badge takes no count tone
    render(<Badge label="x" tone="solid" />)
  })
})

describe('Badge label look', () => {
  const css = readFileSync(join(__dirname, 'Badge.module.css'), 'utf8')
  const rule = /\.label\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''

  test('a quiet grey capsule: --fill behind --ink-2 text', () => {
    assert.match(rule, /background:\s*var\(--fill\)/)
    assert.match(rule, /color:\s*var\(--ink-2\)/)
    assert.match(rule, /border-radius:\s*var\(--r-pill\)/)
  })

  test('caption text, as tall as a StatusPill', () => {
    const pill = readFileSync(join(__dirname, 'StatusPill.module.css'), 'utf8')
    const height = (body: string) => /(?<![\w-])height:\s*([^;]+);/.exec(body)?.[1]
    assert.match(rule, /font-size:\s*var\(--t-cap\)/)
    assert.ok(height(rule))
    assert.equal(height(rule), height(/\.pill\s*\{([^}]*)\}/.exec(pill)?.[1] ?? ''))
  })
})
