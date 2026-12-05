import { test } from 'vitest'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { checkPageCss, checkWeights } from './cssRules'
import { PAGE_CSS_PENDING } from './pageCssPending'

// The app's own stylesheets: the shell keeps to the three weights; every page stylesheet keeps to the three
// weights and the five text sizes, except the files still listed in PAGE_CSS_PENDING.
const src = join(__dirname, '..', '..')
const stylesheets = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return stylesheets(path)
    return name.endsWith('.css') ? [relative(src, path)] : []
  })
const read = (file: string) => readFileSync(join(src, file), 'utf8')
// pages: the routes and the page code outside them (modules/, shared/, components/); the kit (ui/) has its own checker
const pages = ['routes', 'modules', 'shared', 'components'].flatMap((folder) => stylesheets(join(src, folder)))

test('the shell keeps to the three weights', () => {
  const shell = stylesheets(join(src, 'shell'))
  assert.ok(shell.length > 0, 'no shell stylesheets found')
  for (const file of shell) assert.deepEqual(checkWeights(read(file)), [], file)
})

test('the toolbar title is 17px at 500', () => {
  const h1 = /\.h1\s*\{([^}]*)\}/.exec(read('shell/next/Toolbar.module.css'))?.[1] ?? ''
  assert.match(h1, /font-size:\s*var\(--t-head\)/)
  assert.match(h1, /font-weight:\s*500/)
})

test('every migrated page stylesheet keeps to the three weights and the five text sizes', () => {
  assert.ok(pages.length > 0, 'no page stylesheets found')
  for (const file of pages.filter((f) => !PAGE_CSS_PENDING.includes(f))) assert.deepEqual(checkPageCss(read(file)), [], file)
})

test('the not-yet-migrated list holds only page stylesheets that still break a rule', () => {
  for (const file of PAGE_CSS_PENDING) {
    assert.ok(pages.includes(file), `${file} is not a page stylesheet`)
    assert.ok(checkPageCss(read(file)).length > 0, `remove ${file} from PAGE_CSS_PENDING`)
  }
})
