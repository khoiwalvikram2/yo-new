import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'vitest'
import { checkCss } from './cssRules'

const read = (rel: string) => readFileSync(resolve(__dirname, '..', '..', '..', rel), 'utf8')

test('admin no longer imports the shared radius rule', () => assert.equal(/radius\.css/.test(read('src/index.css')), false))
test('the root element no longer asks for square corners', () => assert.equal(/data-ui-radius/.test(read('index.html')), false))
test('controls are 32px and 44px on touch', () => {
  const css = read('src/ui/styles/tokens/size.css')
  assert.match(css, /--ctl:\s*32px/)
  assert.match(css, /--ctl-lg:\s*36px/)
  assert.match(css, /@media \(max-width: 1023px\), \(pointer: coarse\)\s*\{[^}]*--ctl:\s*44px[^}]*--ctl-lg:\s*48px/s)
})
test('the type scale, and the phone scale under 640px', () => {
  const css = read('src/ui/styles/tokens/type.css')
  assert.match(css, /--t-title:\s*30px/)
  assert.match(css, /--t-head:\s*17px/)
  assert.match(css, /--t-body:\s*14px/)
  assert.match(css, /--t-cap:\s*12px/)
  assert.match(css, /@media \(max-width: 639px\)\s*\{[^}]*--t-body:\s*16px[^}]*--t-sec:\s*14px[^}]*--t-cap:\s*13px/s)
})
test('base has a focus ring and stops motion on request', () => {
  const css = read('src/ui/styles/base.css')
  assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--ring\)/s)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/)
})
test('base follows the kit CSS rules', () => assert.deepEqual(checkCss(read('src/ui/styles/base.css')), []))
