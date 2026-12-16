import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { render, screen } from '@testing-library/react'
import { BlockCard } from './parts'

describe('BlockCard', () => {
  test('its head icon is decorative: hidden from assistive tech, the card still named by its title', () => {
    const { container } = render(<BlockCard title="Agents" icon="agents">body</BlockCard>)
    const svg = container.querySelector('h3')!.previousElementSibling!.querySelector('svg')!
    assert.equal(svg.getAttribute('aria-hidden'), 'true')
    assert.ok(screen.getByRole('region', { name: 'Agents' }))
  })
})
