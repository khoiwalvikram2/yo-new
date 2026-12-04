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
