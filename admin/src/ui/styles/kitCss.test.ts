import { test } from 'vitest'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkCss } from './cssRules'
import { KIT_CSS_PENDING } from './kitCssPending'

const dir = join(__dirname, '..', 'components')
const files = readdirSync(dir).filter(f => f.endsWith('.module.css'))
const problems = (file: string) => checkCss(readFileSync(join(dir, file), 'utf8'))

test('every migrated kit stylesheet follows the rules', () => {
  for (const file of files.filter(f => !KIT_CSS_PENDING.includes(f))) assert.deepEqual(problems(file), [], file)
})

test('the pending list holds only files that still break a rule', () => {
  for (const file of KIT_CSS_PENDING) {
    assert.ok(files.includes(file), `${file} is not a kit stylesheet`)
    assert.ok(problems(file).length > 0, `remove ${file} from KIT_CSS_PENDING`)
  }
})
