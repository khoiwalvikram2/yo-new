/**
 * Every deposit hook gives its cards through awardDepositBonuses, with the ref of its own deposit (owner,
 * 2026-12-12: one card per deposit). A hook that still looped awardBonus itself would make cards with no
 * deposit_ref: the player site could not place them under their deposit, claiming one would not cancel the
 * others, and a deposit that gave no bonus would leave nothing in the log.
 *
 * awardDepositBonuses itself is tested in ../bonusDepositAwards.test.ts. This test reads the three hooks' source,
 * the only way to show each is wired (and stays wired) without running a deposit end to end.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')

function read(rel: string): string {
  const p = join(REPO, rel)
  assert.ok(existsSync(p), `expected ${rel} to exist — this wiring test is out of date`)
  return readFileSync(p, 'utf8')
}

/** From the declaration to the next declaration at the same indentation (a top-level function or a resolver). */
function body(source: string, declaration: string): string {
  const start = source.indexOf(declaration)
  assert.notEqual(start, -1, `could not find "${declaration}" — this test needs updating`)
  const indent = /(^|\n)([ \t]*)[^\n]*$/.exec(source.slice(0, start + 1))?.[2] ?? ''
  const rest = source.slice(start + declaration.length)
  const next = rest.search(new RegExp(`\\n${indent}(export (async )?function |async function |[A-Za-z]+: async )`))
  return next === -1 ? rest : rest.slice(0, next)
}

const DIRECT_AWARD = /\bawardBonus\(/

describe('deposit hooks give their cards through awardDepositBonuses with the deposit ref', () => {
  it('a deposit request the admin approves: dr:<deposit request id>', () => {
    const src = body(read('admin-backend/src/repos/deposits/depositRequestsRepo.ts'), 'export async function approveDepositRequest(')
    assert.match(src, /awardDepositBonuses\(/)
    assert.match(src, /depositRef: depositRefFor\.depositRequest\(id\)/)
    assert.doesNotMatch(src, DIRECT_AWARD, 'the hook must not award cards without the deposit ref')
  })

  it('a manual deposit with "apply bonus": adj:<ledger entry id>', () => {
    const src = body(read('admin-backend/src/domains/users/resolvers/mutations.ts'), 'adjustWallet: async (')
    assert.match(src, /awardDepositBonuses\(/)
    assert.match(src, /depositRefFor\.manualDeposit\(/)
    assert.doesNotMatch(src, DIRECT_AWARD, 'the hook must not award cards without the deposit ref')
  })

  it('a WeLivePay order: dr:<its deposit request>, else wlp:<order id>', () => {
    const src = body(read('user-backend/src/repos/welivepayOrdersRepo.ts'), 'async function awardWelivepayDepositSideEffects(')
    assert.match(src, /awardDepositBonuses\(/)
    assert.match(src, /depositRefFor\.depositRequest\(p\.depositRequestId\)/)
    assert.match(src, /depositRefFor\.welivepayOrder\(p\.orderId\)/)
    assert.doesNotMatch(src, DIRECT_AWARD, 'the hook must not award cards without the deposit ref')
  })
})
