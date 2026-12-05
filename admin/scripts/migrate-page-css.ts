// Brings page stylesheets to the page grammar: the three weights (400, 500, 600), the five text sizes with their
// line heights, sentence-case headers and labels, and colour tokens where a token has exactly the hex's value.
//
// Usage (from admin/; paths are relative to admin/src):
//   node scripts/migrate-page-css.ts routes --exclude routes/payments --exclude routes/players --exclude routes/overview
//   ... --write     to change the files (without it, a dry run that prints every change and leaves the files)
// Tests: node --test scripts/migrate-page-css.test.ts
import { readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export type SizeToken = 'title' | 'head' | 'body' | 'sec' | 'cap'
export type ChangeRule = 'weight' | 'weight-title' | 'case' | 'letter-spacing' | 'font-size' | 'line-height' | 'hex'
export interface Change { line: number; selector: string; rule: ChangeRule; from: string; to: string }
export interface Leftover { line: number; selector: string; rule: 'uppercase' | 'font-size' | 'line-height' | 'hex'; text: string; why: string }
export interface Migration { css: string; changes: Change[]; leftovers: Leftover[] }
/** Hex (lower case, six digits) to token name, for rules that apply in both themes, in light only and in dark only. */
export interface ColorTokens { both: Map<string, string>; light: Map<string, string>; dark: Map<string, string> }

// Desktop sizes; the tokens themselves switch to the phone scale.
const SIZES: [SizeToken, number][] = [['title', 30], ['head', 17], ['body', 14], ['sec', 13], ['cap', 12]]

/** The nearest of the five sizes; a tie goes to the larger one, and nothing is smaller than the caption. */
export function nearestSize(px: number): SizeToken {
  let best = SIZES[0]
  for (const size of SIZES) {
    const d = Math.abs(px - size[1])
    const bestD = Math.abs(px - best[1])
    if (d < bestD || (d === bestD && size[1] > best[1])) best = size
  }
  return best[0]
}

// The grammar's 500s: a selector "plainly names" a title, heading, name, label, header cell, link, a row's primary
// text, a tab or the current item when every selector in its list has a subject (its last compound) whose element
// or class words include one of these, unless it ends in a number or count word (.tabCount) or is the main button
// (.primary, .primaryButton). The current item counts only as a class of its own (.item.active), not .activeBetting.
const HEADING_WORDS = new Set(['title', 'heading', 'headline', 'head', 'header', 'name', 'label', 'caption', 'legend', 'term', 'eyebrow', 'divider', 'th', 'thead', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'link', 'primary', 'tab'])
const STATE_CLASSES = new Set(['active', 'current'])
const NUMBER_WORDS = new Set(['count', 'badge', 'value', 'amount', 'total', 'figure', 'score'])

function subjectParts(complex: string): { words: string[]; classes: string[] } {
  const unwrapped = complex.replace(/:global\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, '$1')
  const subject = (unwrapped.trim().split(/\s*[\s>+~]\s*/).pop() ?? '').replace(/::?[\w-]+(\([^)]*\))?/g, ' ').replace(/\[[^\]]*\]/g, ' ')
  // an <a> is a link; a class named "a" is not
  const element = /^a(?![\w-])/.test(subject) ? ['link'] : []
  const classes = subject.match(/[A-Za-z][\w-]*/g) ?? []
  const words = [...element, ...classes.flatMap(n => n.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_-]+/))]
  return { words, classes }
}

export function namesHeading(selector: string): boolean {
  const list = selector.split(/,(?![^(]*\))/)
  return list.every(complex => {
    const { words, classes } = subjectParts(complex)
    const last = words[words.length - 1]
    const mainButton = words.includes('primary') && (last === 'primary' || words.includes('button') || words.includes('btn'))
    const named = words.some(w => HEADING_WORDS.has(w)) || classes.some(c => STATE_CLASSES.has(c))
    return named && !NUMBER_WORDS.has(last) && !mainButton
  })
}

export function parseColorTokens(css: string): ColorTokens {
  const invariant = new Map<string, string>()
  const light = new Map<string, string>()
  const dark = new Map<string, string>()
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim()
    const isLight = /data-theme=["']?light/.test(selector)
    const isDark = /data-theme=["']?dark/.test(selector)
    const into = selector === ':root' ? invariant : isLight && !isDark ? light : isDark && !isLight ? dark : null
    if (!into) continue
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\s*(?:;|$)/g)) into.set(d[1], normalHex(d[2]))
  }
  const names = [...new Set([...invariant.keys(), ...light.keys(), ...dark.keys()])]
  const valueIn = (theme: Map<string, string>, name: string) => theme.get(name) ?? invariant.get(name)
  const byValue = (pick: (name: string) => string | undefined) => {
    const map = new Map<string, string>()
    for (const name of names) {
      const value = pick(name)
      if (value && !map.has(value)) map.set(value, name)
    }
    return map
  }
  return {
    both: byValue(name => (valueIn(light, name) === valueIn(dark, name) ? valueIn(light, name) : undefined)),
    light: byValue(name => valueIn(light, name)),
    dark: byValue(name => valueIn(dark, name)),
  }
}

function normalHex(hex: string): string {
  const h = hex.slice(1).toLowerCase()
  return '#' + (h.length === 3 || h.length === 4 ? [...h].map(c => c + c).join('') : h)
}

interface Declaration { start: number; propStart: number; valueStart: number; valueEnd: number; end: number; prop: string; value: string; sep: string }
interface Edit { start: number; end: number; text: string }

/** The declarations of a rule body, with offsets into the stylesheet. `masked` has its comments blanked out. */
function declarations(masked: string, bodyStart: number, bodyEnd: number): Declaration[] {
  const out: Declaration[] = []
  let depth = 0
  let segStart = bodyStart
  for (let i = bodyStart; i <= bodyEnd; i++) {
    const ch = i < bodyEnd ? masked[i] : ';'
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === ';' && depth === 0) {
      const seg = masked.slice(segStart, i)
      const m = /^(\s*)([-\w]+)(\s*:\s*)([\s\S]*?)\s*$/.exec(seg)
      if (m) {
        const propStart = segStart + m[1].length
        const valueStart = propStart + m[2].length + m[3].length
        out.push({ start: segStart, propStart, valueStart, valueEnd: valueStart + m[4].length, end: i < bodyEnd ? i + 1 : i, prop: m[2].toLowerCase(), value: m[4], sep: m[3] })
      }
      segStart = i + 1
    }
  }
  return out
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length
const PX_ONLY = /^(\d*\.?\d+)px(\s*!important)?$/

/** Migrates one stylesheet. Edits are made by offset, so comments and formatting stay as they were. */
export function migrateCss(css: string, tokens: ColorTokens): Migration {
  const masked = css.replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' '))
  const edits: Edit[] = []
  const changes: Change[] = []
  const leftovers: Leftover[] = []

  for (const block of masked.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selector = (block[1].split(';').pop() ?? '').trim().replace(/\s+/g, ' ')
    if (!selector || selector.startsWith('@')) continue
    const bodyStart = (block.index ?? 0) + block[1].length + 1
    const decls = declarations(masked, bodyStart, bodyStart + block[2].length)
    const heading = namesHeading(selector)
    const theme = /data-theme=["']?dark/.test(selector) ? 'dark' : /data-theme=["']?light/.test(selector) ? 'light' : 'both'
    const note = (d: Declaration, rule: ChangeRule, from: string, to: string) =>
      changes.push({ line: lineAt(css, d.propStart), selector, rule, from, to })
    const replace = (start: number, end: number, text: string) => edits.push({ start, end, text })
    // Removes a declaration through its semicolon, with its own line's indent and line break (or, in a one-line
    // rule, the space before it). A comment before it stays.
    const remove = (d: Declaration) => {
      let start = d.propStart
      while (start > d.start && /[ \t]/.test(css[start - 1])) start--
      if (start > d.start && css[start - 1] === '\n') start--
      edits.push({ start, end: d.end, text: '' })
    }
    const weightTo = (w: string): string | null => {
      const heavy = w === 'bold' || w === 'bolder' || Number(w) > 600
      if (heavy) return heading ? '500' : '600'
      return w === '600' && heading ? '500' : null
    }
    const height = decls.find(d => d.prop === 'height' || d.prop === 'min-height')?.value.trim()

    let migratedSize: { token: SizeToken; decl: Declaration } | null = null
    for (const d of decls) {
      if (d.prop === 'font-weight') {
        const w = d.value.replace(/\s*!important$/, '').trim()
        const to = weightTo(w)
        if (to) {
          replace(d.valueStart, d.valueStart + w.length, to)
          note(d, to === '500' ? 'weight-title' : 'weight', w, to)
        }
      } else if (d.prop === 'font-size') {
        const m = PX_ONLY.exec(d.value.trim())
        if (m) {
          const token = nearestSize(Number(m[1]))
          replace(d.valueStart, d.valueStart + m[1].length + 2, `var(--t-${token})`)
          note(d, 'font-size', `${m[1]}px`, `var(--t-${token})`)
          migratedSize = { token, decl: d }
        } else if (/\dpx/.test(d.value)) {
          leftovers.push({ line: lineAt(css, d.propStart), selector, rule: 'font-size', text: d.value.trim(), why: 'not a plain pixel size' })
        }
      } else if (d.prop === 'font') {
        migrateShorthand(d)
      } else if (d.prop === 'text-transform' && d.value.trim() === 'uppercase') {
        if (heading) {
          remove(d)
          note(d, 'case', 'uppercase', 'sentence case')
        } else {
          leftovers.push({ line: lineAt(css, d.propStart), selector, rule: 'uppercase', text: 'text-transform: uppercase', why: 'not a header or label' })
        }
      } else if (d.prop === 'letter-spacing' && heading && /^\+?(\d*\.?\d+)(em|px|rem)$/.test(d.value.trim()) && parseFloat(d.value) > 0) {
        remove(d)
        note(d, 'letter-spacing', d.value.trim(), 'none')
      }
      if (d.prop !== 'font-size' && d.prop !== 'font') migrateHex(d)
    }

    if (migratedSize) {
      const { token, decl } = migratedSize
      const lh = decls.find(d => d.prop === 'line-height')
      const value = lh?.value.trim()
      if (!lh) {
        const lead = css.slice(decl.start, decl.propStart)
        const indent = lead.includes('\n') ? '\n' + lead.slice(lead.lastIndexOf('\n') + 1) : lead
        const text = `line-height${decl.sep}var(--l-${token})`
        edits.push(decl.end > decl.valueEnd && css[decl.end - 1] === ';' ? { start: decl.end, end: decl.end, text: `${indent}${text};` } : { start: decl.valueEnd, end: decl.valueEnd, text: `;${indent}${text}` })
        note(decl, 'line-height', '(inherited)', `var(--l-${token})`)
      } else if (value && /^\d*\.?\d+px$/.test(value) && value === height) {
        leftovers.push({ line: lineAt(css, lh.propStart), selector, rule: 'line-height', text: value, why: 'centres the text in a fixed height; kept' })
      } else if (value && (/^\d*\.?\d+px$/.test(value) || (/^\d*\.?\d+$/.test(value) && Number(value) >= 1.25))) {
        replace(lh.valueStart, lh.valueStart + value.length, `var(--l-${token})`)
        note(lh, 'line-height', value, `var(--l-${token})`)
      }
    }

    function migrateShorthand(d: Declaration) {
      const value = css.slice(d.valueStart, d.valueEnd)
      const m = /(^|\s)(?:(\d{3}|bold|bolder)\s+)?(\d*\.?\d+)px(?:\/(\S+))?(?=\s)/.exec(value)
      if (!m) {
        if (/\dpx/.test(value)) leftovers.push({ line: lineAt(css, d.propStart), selector, rule: 'font-size', text: value, why: 'not a plain pixel size' })
        return
      }
      const [, lead, weight, px, lh] = m
      const token = nearestSize(Number(px))
      const newWeight = weight ? (weightTo(weight) ?? weight) : undefined
      const newLh = lh === undefined || /^\d*\.?\d+px$/.test(lh) || (/^\d*\.?\d+$/.test(lh) && Number(lh) >= 1.25) ? `var(--l-${token})` : lh
      const text = `${lead}${newWeight ? newWeight + ' ' : ''}var(--t-${token})/${newLh}`
      replace(d.valueStart + m.index, d.valueStart + m.index + m[0].length, text)
      if (weight && newWeight !== weight) note(d, newWeight === '500' ? 'weight-title' : 'weight', weight, newWeight ?? weight)
      note(d, 'font-size', `${px}px`, `var(--t-${token})`)
      if (newLh !== lh) note(d, 'line-height', lh ?? '(normal)', newLh)
    }

    function migrateHex(d: Declaration) {
      for (const h of d.value.matchAll(/(?<![\w&-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g)) {
        // a token that is the same in both themes first, so a themed rule does not borrow a role from that theme
        const name = tokens.both.get(normalHex(h[0])) ?? (theme === 'both' ? undefined : tokens[theme].get(normalHex(h[0])))
        const start = d.valueStart + (h.index ?? 0)
        if (name) {
          replace(start, start + h[0].length, `var(${name})`)
          note(d, 'hex', h[0], `var(${name})`)
        } else {
          leftovers.push({ line: lineAt(css, d.propStart), selector, rule: 'hex', text: h[0], why: theme === 'both' ? 'no token has this value in both themes' : `no token has this value in ${theme}` })
        }
      }
    }
  }

  let out = css
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  changes.sort((a, b) => a.line - b.line)
  return { css: out, changes, leftovers }
}

/** Stylesheets under the given folders of `root`, minus the excluded ones, as sorted paths relative to `root`. */
export function listStylesheets(root: string, include: readonly string[], exclude: readonly string[]): string[] {
  const base = realpathSync(root)
  const inside = (p: string) => {
    const abs = resolve(base, p)
    if (abs !== base && !abs.startsWith(base + sep)) throw new Error(`${p} is outside ${base}`)
    return abs
  }
  const skip = exclude.map(inside)
  const walk = (path: string): string[] => {
    if (skip.some(s => path === s || path.startsWith(s + sep))) return []
    if (statSync(path).isDirectory()) return readdirSync(path).flatMap(name => walk(join(path, name)))
    return path.endsWith('.css') ? [relative(base, path)] : []
  }
  return [...new Set(include.map(inside).flatMap(walk))].sort()
}

function main(argv: string[]) {
  const write = argv.includes('--write')
  const include: string[] = []
  const exclude: string[] = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--write') continue
    if (argv[i] === '--exclude') exclude.push(argv[++i])
    else include.push(argv[i])
  }
  if (include.length === 0) {
    console.error('usage: node scripts/migrate-page-css.ts <path under src>... [--exclude <path>]... [--write]')
    process.exit(2)
  }
  const root = fileURLToPath(new URL('../src', import.meta.url))
  const tokens = parseColorTokens(readFileSync(join(root, 'ui/styles/tokens/color.css'), 'utf8'))
  const totals = new Map<string, number>()
  let filesChanged = 0
  for (const file of listStylesheets(root, include, exclude)) {
    const css = readFileSync(join(root, file), 'utf8')
    const { css: next, changes, leftovers } = migrateCss(css, tokens)
    for (const c of changes) {
      console.log(`${file}:${c.line}\t${c.selector}\t${c.rule}\t${c.from} -> ${c.to}`)
      totals.set(c.rule, (totals.get(c.rule) ?? 0) + 1)
    }
    for (const l of leftovers) {
      console.log(`${file}:${l.line}\t${l.selector}\tLEFT ${l.rule}\t${l.text} (${l.why})`)
      totals.set(`left ${l.rule}`, (totals.get(`left ${l.rule}`) ?? 0) + 1)
    }
    if (next !== css) {
      filesChanged++
      if (write) writeFileSync(join(root, file), next)
    }
  }
  console.log(`\n${write ? 'Changed' : 'Would change'} ${filesChanged} files: ${[...totals].map(([k, v]) => `${k} ${v}`).join(', ')}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
