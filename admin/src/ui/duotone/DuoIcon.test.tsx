import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { render } from '@testing-library/react'
import { DuoIcon } from './DuoIcon'
import { solarIcon } from './solarIcon'
import { SOLAR } from './solarData'
import { DASH_ICON, NAV_SOLAR } from './meanings'

describe('DuoIcon', () => {
  test('draws every part of the icon, the light half at half opacity, filled with the text colour', () => {
    const { container } = render(<DuoIcon name="add-circle" size={18} />)
    const svg = container.querySelector('svg')!
    assert.equal(svg.getAttribute('fill'), 'currentColor')
    assert.equal(svg.getAttribute('width'), '18')
    assert.equal(svg.getAttribute('aria-hidden'), 'true')
    const paths = svg.querySelectorAll('path')
    assert.equal(paths.length, SOLAR['add-circle'].length)
    assert.equal(paths[0].getAttribute('opacity'), '0.5')
  })

  test('a <g> wrapper is flattened: its opacity and fill rule land on each path', () => {
    const [, first] = SOLAR['dollar'][0]
    assert.equal(first.fillRule, 'evenodd')
    assert.equal(first.opacity, 0.5)
  })

  test('an aria-label makes it an image', () => {
    const { container } = render(<DuoIcon name="crown" aria-label="Top player" />)
    const svg = container.querySelector('svg')!
    assert.equal(svg.getAttribute('role'), 'img')
    assert.equal(svg.getAttribute('aria-hidden'), null)
  })

  test('solarIcon gives one stable component per name and ignores a stroke', () => {
    assert.equal(solarIcon('crown'), solarIcon('crown'))
    const Crown = solarIcon('crown')
    const { container } = render(<Crown stroke={1.7} />)
    assert.equal(container.querySelector('svg')!.getAttribute('stroke'), null)
  })

  test('every meaning and nav key names an icon that exists', () => {
    for (const name of [...Object.values(DASH_ICON), ...Object.values(NAV_SOLAR)]) assert.ok(name in SOLAR, name)
  })
})
