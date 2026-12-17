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

/** The weight a rule body sets, from font-weight or the font shorthand. */
const weightOf = (body: string) =>
  /(?<![\w-])font-weight:\s*([^;]+)/.exec(body)?.[1].trim() ?? /(?<![\w-])font:\s*(\d{3})\s/.exec(body)?.[1]
const ruleIn = (file: string, selector: string) => rulesOf(readFileSync(join(dir, file), 'utf8')).find(r => r.selector === selector)?.body ?? ''

// The page grammar's three weights: 400 text, 500 titles, labels and the current item, and 600 only for big
// numbers, count badges, the main (and solid danger) button, a short emphasis inside a sentence, and glyphs.
const KIT_SEMIBOLD = [
  'Avatar.module.css .avatar', // initials
  'Badge.module.css .badge', // count badge
  'Button.module.css .primary',
  'Button.module.css .dangerSolid',
  'Calendar.module.css .isSel, .isSel:hover:not(:disabled)', // the chosen day's number
  'ChartTip.module.css .tip', // the number under the pointer
  'CountUp.module.css .bump', // the "+₹…" rising from a figure
  'Donut.module.css .center b', // the whole, or the picked part's share, in the ring's middle
  'FieldShell.module.css .count.over', // a count past its limit
  'FlowBars.module.css .row b', // the tooltip's numbers
  'FilterBar.module.css .summary :is(b, strong)', // emphasis inside "5 of 86 requests"
  'FilterBar.module.css .popoverCount', // count badge
  'FormBar.module.css .count', // count badge
  'LineChart.module.css .on', // the chosen point's tick
  'LineChart.module.css .row b', // the tooltip's numbers
  'Menu.module.css .check', // the check glyph
  'SegmentedControl.module.css .count', // count badge
  'Sheet.module.css .done', // the sheet's one action
  'Stat.module.css .value', // big number
  'Stat.module.css .movement', // the delta's number
  'Steps.module.css .marker', // the step number
  'Tabs.module.css .count', // count badge
]

test('600 is kept for numbers, counts, the main button and emphasis; titles, labels and the current item are 500', () => {
  const semibold = sheets.flatMap(({ file, css }) =>
    rulesOf(css).filter(r => weightOf(r.body) === '600').map(r => `${file} ${r.selector}`))
  assert.deepEqual(semibold.filter(s => !KIT_SEMIBOLD.includes(s)), [])
  assert.deepEqual(KIT_SEMIBOLD.filter(s => !semibold.includes(s)), [], 'remove these from KIT_SEMIBOLD')
})

test('a table header is small, grey, 500 and in sentence case', () => {
  const th = ruleIn('Table.module.css', '.head th')
  assert.match(th, /font-size:\s*var\(--t-cap\)/)
  assert.equal(weightOf(th), '500')
  assert.match(th, /(?<![\w-])color:\s*var\(--ink-3\)/)
  assert.doesNotMatch(th, /text-transform|letter-spacing/)
})

test('a row\'s primary cell and a card title are ink at 500', () => {
  const key = ruleIn('Table.module.css', '.table td.key')
  assert.equal(weightOf(key), '500')
  assert.match(key, /(?<![\w-])color:\s*var\(--ink\)/)
  assert.equal(weightOf(ruleIn('Card.module.css', '.title')), '500')
  assert.equal(weightOf(ruleIn('DataTable.module.css', '.cardTitle')), '500')
})

// A link in a cell is the row's name, not a control: ink at 500, underlined on hover and keyboard focus. The
// selectors stay at an element's specificity (:where), so a page's own link class and a Button-styled link win.
test('a plain link in a table cell is ink at 500, underlined on hover and focus, and yields to any class', () => {
  const link = ruleIn('Table.module.css', ':where(.table td) a')
  assert.match(link, /(?<![\w-])color:\s*var\(--ink\)/)
  assert.equal(weightOf(link), '500')
  assert.doesNotMatch(link, /text-decoration:\s*underline/)
  const hover = ruleIn('Table.module.css', ':where(.table td) a:where(:hover, :focus-visible)')
  assert.match(hover, /text-decoration(-line)?:\s*underline/)
})

test('a status tab\'s count is grey, and ink on the chosen tab', () => {
  assert.match(ruleIn('SegmentedControl.module.css', '.count'), /background:\s*var\(--track\)/)
  const chosen = ruleIn('SegmentedControl.module.css', ".button[aria-pressed='true'] .count, .button[aria-selected='true'] .count")
  assert.match(chosen, /background:\s*var\(--prime\)/)
  assert.match(chosen, /(?<![\w-])color:\s*var\(--prime-on\)/)
})

test('a stat in a strip: the label in --ink-2, one sub line in caption grey', () => {
  const label = ruleIn('Stat.module.css', '.segment .label')
  assert.match(label, /(?<![\w-])color:\s*var\(--ink-2\)/)
  assert.match(label, /font-size:\s*var\(--t-sec\)/)
  const sub = ruleIn('Stat.module.css', '.segment .delta')
  assert.match(sub, /font-size:\s*var\(--t-cap\)/)
  assert.match(sub, /line-height:\s*var\(--l-cap\)/)
  assert.match(sub, /(?<![\w-])color:\s*var\(--ink-3\)/)
})
