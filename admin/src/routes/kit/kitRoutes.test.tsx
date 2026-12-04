import { test } from 'vitest'
import assert from 'node:assert/strict'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { kitRoutes } from './kitRoutes'
import { KitPreviewPage, sortSections } from './KitPreviewPage'
import { KitFramePage } from './KitFramePage'

test('there is no preview route outside development', () => assert.deepEqual(kitRoutes(false), []))
test('development gets the preview and the frame', () =>
  assert.deepEqual(kitRoutes(true).map((r) => r.path), ['/kit-preview', '/kit-frame']))

test('the page shows the Foundations section', () => {
  render(<MemoryRouter><KitPreviewPage /></MemoryRouter>)
  assert.ok(screen.getByRole('heading', { name: 'Foundations' }))
  cleanup()
})

test('sections are listed in the order of their meta', () => {
  const C = () => null
  const sorted = sortSections([
    { meta: { id: 'b', title: 'B', order: 30 }, Component: C },
    { meta: { id: 'a', title: 'A', order: 10 }, Component: C },
  ])
  assert.deepEqual(sorted.map((s) => s.meta.order), [10, 30])
})

test('the frame offers a 360px small phone, the narrowest width the kit must fit', () => {
  render(<MemoryRouter initialEntries={['/kit-frame?w=360']}><KitFramePage /></MemoryRouter>)
  assert.equal(screen.getByTitle('Kit preview').getAttribute('width'), '360')
  cleanup()
})

test('the frame asks for the chosen width and theme', () => {
  render(<MemoryRouter initialEntries={['/kit-frame?w=390&theme=dark']}><KitFramePage /></MemoryRouter>)
  const frame = screen.getByTitle('Kit preview')
  assert.equal(frame.getAttribute('width'), '390')
  assert.ok(frame.getAttribute('src')!.endsWith('/kit-preview?audit=1&theme=dark'))
  cleanup()
})

test('the frame publishes the audit it is sent', () => {
  const { container } = render(<MemoryRouter initialEntries={['/kit-frame']}><KitFramePage /></MemoryRouter>)
  const audit = { width: 390, textSizes: [13], smallTargets: [], sidewaysScroll: false }
  const source = (screen.getByTitle('Kit preview') as HTMLIFrameElement).contentWindow
  fireEvent(window, new MessageEvent('message', { data: { type: 'kit-audit', audit }, origin: window.location.origin, source }))
  assert.deepEqual(JSON.parse(container.querySelector('#kit-audit')!.textContent!), audit)
  cleanup()
})

test('the frame ignores an audit that does not come from its own iframe', () => {
  const { container } = render(<MemoryRouter initialEntries={['/kit-frame']}><KitFramePage /></MemoryRouter>)
  const audit = { width: 390, textSizes: [13], smallTargets: [], sidewaysScroll: false }
  fireEvent(window, new MessageEvent('message', { data: { type: 'kit-audit', audit }, origin: window.location.origin, source: window }))
  assert.equal(container.querySelector('#kit-audit')!.textContent, '')
  cleanup()
})

test('the preview stylesheet follows the kit CSS rules', async () => {
  const { readFileSync } = await import('node:fs')
  const { checkCss } = await import('../../ui/styles/cssRules')
  assert.deepEqual(checkCss(readFileSync(`${__dirname}/KitPreviewPage.module.css`, 'utf8')), [])
})
