import { test } from 'vitest'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkCss } from './cssRules'
import { KIT_CSS_PENDING } from './kitCssPending'

const dir = join(__dirname, '..', 'components')
const chartsDir = join(__dirname, '..', 'charts')
const stylesheets = (folder: string) => readdirSync(folder).filter(f => f.endsWith('.module.css'))
const files = stylesheets(dir)
const problems = (file: string, folder = dir) => checkCss(readFileSync(join(folder, file), 'utf8'))

test('every migrated kit stylesheet follows the rules', () => {
  for (const file of files.filter(f => !KIT_CSS_PENDING.includes(f))) assert.deepEqual(problems(file), [], file)
})

test('every chart stylesheet follows the rules', () => {
  const charts = stylesheets(chartsDir)
  assert.ok(charts.length > 0, 'no chart stylesheets found')
  for (const file of charts) assert.deepEqual(problems(file, chartsDir), [], file)
})

test('the pending list holds only files that still break a rule', () => {
  for (const file of KIT_CSS_PENDING) {
    assert.ok(files.includes(file), `${file} is not a kit stylesheet`)
    assert.ok(problems(file).length > 0, `remove ${file} from KIT_CSS_PENDING`)
  }
})

/** Every innermost rule of a stylesheet as selector and body; an at-rule's wrapper is passed through. */
function rulesOf(css: string): { selector: string; body: string }[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].trim().replace(/\s+/g, ' '), body: m[2] }))
}
const sheets = [
  ...files.map(file => ({ file, css: readFileSync(join(dir, file), 'utf8') })),
  ...stylesheets(chartsDir).map(file => ({ file, css: readFileSync(join(chartsDir, file), 'utf8') })),
]

test('every focus ring is the solid accent line with the soft halo beyond it', () => {
  const wrong: string[] = []
  for (const { file, css } of sheets) {
    for (const { selector, body } of rulesOf(css)) {
      const outline = /(?<![\w-])outline:\s*([^;]+)/.exec(body)?.[1].trim()
      if (!outline || /^(0|none)$|transparent/.test(outline)) continue
      if (!/2px solid var\(--acc-ink\)/.test(outline) || !/box-shadow:[^;]*var\(--ring\)/.test(body)) wrong.push(`${file} ${selector}: ${outline}`)
    }
  }
  assert.deepEqual(wrong, [])
})

// Surfaces the focus manager may focus itself (no ring round a whole card), and two controls whose ring is
// drawn on a part (the Switch's track, the Slider's thumb), which forced colours keep.
const NO_OUTLINE = [
  'Calendar.module.css .popover:focus',
  'Dialog.module.css .dialog',
  'FilterBar.module.css .bar:focus',
  'Menu.module.css .menu:focus, .sheetMenu:focus',
  'Popover.module.css .popover:focus',
  'Sheet.module.css .sheet:focus',
  'Slider.module.css .range:focus-visible',
  'Switch.module.css .switch:focus-visible',
]

test('a focusable control keeps a transparent outline, so forced colours still show its focus', () => {
  const dropped: string[] = []
  for (const { file, css } of sheets) {
    for (const { selector, body } of rulesOf(css)) {
      if (/(?<![\w-])outline:\s*(0|none)\s*(;|$)/.test(body)) dropped.push(`${file} ${selector}`)
    }
  }
  assert.deepEqual(dropped.filter(d => !NO_OUTLINE.includes(d)), [])
})

test.each([
  ['TextField.module.css', '.field.error', '.field.error:not(.disabled):focus-within'],
  ['NumberField.module.css', '.field.error', '.field.error:not(.disabled):focus-within'],
  ['Select.module.css', '.error .select', '.error .select:focus'],
  ['DateField.module.css', '.input.invalid', '.input.invalid:focus:not(:disabled)'],
  ['Listbox.module.css', '.error', '.error:focus-within'],
  ['Textarea.module.css', '.textarea.error', '.textarea.error:not(:disabled):focus-visible'],
])('%s: an errored field looks different when it takes focus', (file, resting, focused) => {
  const rules = rulesOf(readFileSync(join(dir, file), 'utf8'))
  const shadow = (selector: string) => {
    const rule = rules.find(r => r.selector.split(', ').includes(selector))
    return /box-shadow:\s*([^;]+)/.exec(rule?.body ?? '')?.[1].trim()
  }
  assert.ok(shadow(resting), `${resting} draws the error`)
  assert.ok(shadow(focused), `${focused} has its own look`)
  assert.notEqual(shadow(focused), shadow(resting))
})
