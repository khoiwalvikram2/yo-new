import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, test } from 'vitest'
import { contrastRatio, flatten, parseColor } from './contrast'

// Every token name tokens.css declared before the split. 228 CSS modules read them.
const LEGACY_TOKEN_NAMES = [
  '--acc-a',
  '--acc-h',
  '--acc-ink',
  '--acc-on',
  '--acc-soft-h',
  '--acc-soft',
  '--acc-tint-h',
  '--acc-tint',
  '--acc',
  '--accent-bg',
  '--accent',
  '--app',
  '--axis',
  '--back-2',
  '--back-3',
  '--back-text',
  '--back',
  '--banner-line',
  '--banner',
  '--bar-muted',
  '--bar',
  '--blue-bg',
  '--blue',
  '--card-pad',
  '--chrome-2',
  '--chrome-3',
  '--chrome-4',
  '--chrome-edge',
  '--chrome-line-2',
  '--chrome-line',
  '--chrome-link',
  '--chrome-muted',
  '--chrome-red',
  '--chrome-soft',
  '--chrome',
  '--cross',
  '--disabled-bg',
  '--disabled-fg',
  '--ease',
  '--field',
  '--fill-a',
  '--fill-b',
  '--float',
  '--focus-border',
  '--focus-ring',
  '--font-ui',
  '--grid',
  '--h-amb-bg',
  '--h-amb',
  '--h-blu-bg',
  '--h-blu',
  '--h-grn-bg',
  '--h-grn',
  '--h-ind-bg',
  '--h-ind',
  '--h-red-bg',
  '--h-red',
  '--h-vio-bg',
  '--h-vio',
  '--hair',
  '--head-bg',
  '--head-hover',
  '--head-line',
  '--head-press',
  '--hover',
  '--ink-2',
  '--ink-3',
  '--ink',
  '--lay-2',
  '--lay-3',
  '--lay-text',
  '--lay',
  '--line-2',
  '--line-3',
  '--line',
  '--link',
  '--neg-bg',
  '--neg-h',
  '--neg-ink',
  '--neg-on',
  '--odds-ink',
  '--odds-muted',
  '--ok-bg',
  '--ok',
  '--panel-2',
  '--panel-line',
  '--panel-w',
  '--panel',
  '--pos-ink',
  '--press',
  '--r-card',
  '--r-ctl',
  '--r-pill',
  '--r-row',
  '--r-tile-s',
  '--r-tile',
  '--rail-badge-ink',
  '--rail-badge',
  '--rail-cur-h',
  '--rail-cur',
  '--rail-h',
  '--rail-ic-on',
  '--rail-ic',
  '--rail-line',
  '--rail-on',
  '--rail-ring',
  '--rail-w',
  '--rail',
  '--ring',
  '--s1',
  '--s2',
  '--s3',
  '--sb-h',
  '--sb',
  '--scrim',
  '--sh-dlg',
  '--sh-pop',
  '--sh-tip',
  '--sh',
  '--surf-3',
  '--surf',
  '--sw-on',
  '--t-1',
  '--t-2',
  '--t-3',
  '--tick',
  '--track',
  '--vip-tier-default',
  '--viz-amber-bg',
  '--viz-amber',
  '--viz-blue-bg',
  '--viz-blue',
  '--viz-cyan-bg',
  '--viz-cyan',
  '--viz-green-bg',
  '--viz-green',
  '--viz-on',
  '--viz-rose-bg',
  '--viz-rose',
  '--viz-violet-bg',
  '--viz-violet',
  '--warn-bg',
  '--warn',
  '--wave-2',
  '--wave',
  '--z-drawer',
  '--z-modal',
  '--z-pop',
  '--z-shell',
  '--z-tip',
  '--z-toast',
]

const DIR = resolve('src/ui/styles')
const FILES = ['tokens.css', 'tokens/color.css', 'tokens/type.css', 'tokens/size.css', 'tokens/legacy-shell.css']
const read = (f: string) => readFileSync(resolve(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule { selectors: string[]; decls: Record<string, string> }

/** Top-level rules only; at-rule bodies are kept apart in `atRules`. */
function parse(css: string): { rules: Rule[]; atRules: string[] } {
  const rules: Rule[] = []
  const atRules: string[] = []
  let i = 0
  while (i < css.length) {
    const open = css.indexOf('{', i)
    if (open < 0) break
    const head = css.slice(i, open).trim().split(';').pop()!.trim()
    let depth = 1
    let j = open + 1
    while (depth > 0 && j < css.length) {
      if (css[j] === '{') depth++
      else if (css[j] === '}') depth--
      j++
    }
    const body = css.slice(open + 1, j - 1)
    if (head.startsWith('@')) atRules.push(`${head} { ${body} }`)
    else {
      const decls: Record<string, string> = {}
      for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) decls[m[1]] = m[2].trim().replace(/\s+/g, ' ')
      rules.push({ selectors: head.split(',').map((s) => s.trim()), decls })
    }
    i = j
  }
  return { rules, atRules }
}

const parsed = FILES.map((f) => parse(read(f)))
const allRules = parsed.flatMap((p) => p.rules)
const colorCss = read('tokens/color.css')

/** Name to value for one theme: bare :root rules apply to both, the themed blocks to their own. */
function tokensFor(theme: 'light' | 'dark'): Record<string, string> {
  const out: Record<string, string> = {}
  const own = `[data-theme="${theme}"]`
  const applies = (r: Rule) => (r.selectors.length === 1 && r.selectors[0] === ':root') || r.selectors.includes(own)
  for (const r of allRules.filter(applies)) Object.assign(out, r.decls)
  return out
}

const rgb = (value: string) => parseColor(value)
const ratio = (t: Record<string, string>, fg: string, bg: string, over = '--surf') => {
  const ground = flatten(rgb(t[over]), [255, 255, 255])
  return contrastRatio(flatten(rgb(t[fg]), ground), flatten(rgb(t[bg]), ground))
}

test('every token name declared before is still declared', () => {
  const declared = new Set(allRules.flatMap((r) => Object.keys(r.decls)))
  assert.deepEqual(LEGACY_TOKEN_NAMES.filter((n) => !declared.has(n)), [])
})

test('light values match the brand look', () => {
  const t = tokensFor('light')
  assert.equal(t['--app'], '#f3f3f6'); assert.equal(t['--surf'], '#ffffff'); assert.equal(t['--field'], '#f5f5f7')
  assert.equal(t['--ink'], '#111111'); assert.equal(t['--ink-2'], '#3d3d42'); assert.equal(t['--ink-3'], '#66666e'); assert.equal(t['--ink-4'], '#8c8c93')
  assert.equal(t['--acc'], '#595afc'); assert.equal(t['--acc-ink'], '#4a4bea'); assert.equal(t['--prime'], '#111111'); assert.equal(t['--prime-on'], '#ffffff')
  assert.equal(t['--ok'], '#0a7a55'); assert.equal(t['--warn'], '#845700'); assert.equal(t['--neg-ink'], '#b3261e'); assert.equal(t['--prog'], '#035f94')
  assert.equal(t['--mint'], '#33e1a9'); assert.equal(t['--sun'], '#ffc72e'); assert.equal(t['--hero'], '#141416')
})

test('dark values match the brand look', () => {
  const t = tokensFor('dark')
  assert.equal(t['--app'], '#0b0b0d'); assert.equal(t['--surf'], '#161618'); assert.equal(t['--ink'], '#f5f5f7')
  assert.equal(t['--acc'], '#595afc'); assert.equal(t['--acc-ink'], '#8f90ff'); assert.equal(t['--prime'], '#f5f5f7'); assert.equal(t['--prime-on'], '#111111')
  assert.equal(t['--prog'], '#7dd3fc'); assert.equal(t['--hero'], '#1b1b1f')
})

test('the interface font is Urbanist', () => assert.match(tokensFor('light')['--font-ui'], /^"Urbanist"/))

test('index.html loads Urbanist 400 to 700 and no longer loads Inter', () => {
  const html = readFileSync(resolve('index.html'), 'utf8')
  const link = html.match(/<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/)?.[0] ?? ''
  assert.ok(link.includes('family=Urbanist:wght@400;500;600;700'), link)
  assert.ok(!link.includes('Inter'), link)
})

describe.each(['light', 'dark'] as const)('contrast, %s', (theme) => {
  const t = tokensFor(theme)
  test('text clears 4.5 to 1 on its surface', () => {
    const pairs: [string, string, string?][] = [
      ['--ink', '--surf'], ['--ink-2', '--surf'], ['--ink-3', '--surf'], ['--acc-ink', '--surf'],
      ['--acc-on', '--acc'], ['--prime-on', '--prime'], ['--hero-text', '--hero'], ['--hero-sec', '--hero'],
      ['--ok', '--ok-bg'], ['--warn', '--warn-bg'], ['--neg-ink', '--neg-bg'], ['--prog', '--prog-bg'],
    ]
    for (const [fg, bg] of pairs) assert.ok(ratio(t, fg, bg) >= 4.5, `${fg} on ${bg}: ${ratio(t, fg, bg).toFixed(2)}`)
  })
  test('the focus line clears 3 to 1 on a card and on the page', () => {
    for (const bg of ['--surf', '--app']) assert.ok(ratio(t, '--acc-ink', bg) >= 3, `--acc-ink on ${bg}: ${ratio(t, '--acc-ink', bg).toFixed(2)}`)
  })
  test('the word "Optional" clears 4.5 to 1 on a card and on the page', () => {
    for (const bg of ['--surf', '--app']) assert.ok(ratio(t, '--ink-3', bg) >= 4.5, `--ink-3 on ${bg}: ${ratio(t, '--ink-3', bg).toFixed(2)}`)
  })
  test('placeholder grey clears 3 to 1 on a card', () => {
    assert.ok(ratio(t, '--ink-4', '--surf') >= 3, `${ratio(t, '--ink-4', '--surf').toFixed(2)}`)
  })
})

test('dark values apply to a descendant region, not only the root', () => {
  const dark = allRules.find((r) => r.decls['--app'] === '#0b0b0d')
  assert.ok(dark?.selectors.includes('[data-theme="dark"]'))
})

test('glass and floating surfaces turn solid when less transparency is asked for', () => {
  const rule = parsed.flatMap((p) => p.atRules).find((a) => a.startsWith('@media (prefers-reduced-transparency: reduce)'))
  assert.ok(rule && /--glass:\s*var\(--surf\)/.test(rule) && /--float:\s*var\(--surf\)/.test(rule))
  assert.ok(colorCss.includes('prefers-reduced-transparency'))
})

test('old names keep working', () => {
  const t = tokensFor('light')
  assert.equal(t['--blue'], 'var(--prog)')
})

test('the old radius alias is 12px', () => assert.equal(tokensFor('light')['--ui-radius'], '12px'))

test('no token file is over 500 lines', () => {
  for (const f of FILES) assert.ok(readFileSync(resolve(DIR, f), 'utf8').split('\n').length <= 500, f)
})
