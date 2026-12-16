/** The seven staff role templates in seedDefaultRBAC carry overview.dashboard:view (migration 0033 backfills existing tenants). */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../rbacRepo.ts', import.meta.url), 'utf8')
const ROLES = ['Finance Manager', 'Customer Support', 'Compliance Officer', 'Marketing Manager', 'Sports Operator', 'Casino Operator', 'Matka Operator']

describe('staff role templates', () => {
  for (const role of ROLES) {
    it(`${role} has overview.dashboard:view`, () => {
      const start = src.indexOf(`setRolePermissions('${role}', [`)
      assert.ok(start >= 0, 'template found')
      const block = src.slice(start, src.indexOf('], tenant)', start))
      assert.equal(block.split("{ domain: 'overview.dashboard', action: 'view' }").length - 1, 1)
    })
  }
})
