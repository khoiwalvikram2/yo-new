import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AGENTS, SHARE_UNDER_AGENTS, agentOfPlayer } from './agentsDemoPlan.js'

test('the tree is valid: parents exist, levels follow parents, one suspended, two new, all schemes', () => {
  const by = new Map(AGENTS.map((a) => [a.key, a]))
  assert.equal(by.size, AGENTS.length)
  for (const a of AGENTS) assert.equal(a.level, a.parent ? by.get(a.parent)!.level + 1 : 0)
  assert.equal(AGENTS.filter((a) => a.status === 'SUSPENDED').length, 1)
  assert.equal(AGENTS.filter((a) => a.ageDays < 7).length, 2)
  assert.deepEqual([...new Set(AGENTS.map((a) => a.scheme))].sort(), ['COMMISSION', 'CREDIT', 'SHARING'])
  assert.ok(AGENTS.filter((a) => a.scheme === 'CREDIT').every((a) => a.chips > 0 && (!a.parent || by.get(a.parent)!.scheme === 'CREDIT')))
})

test('player assignment is stable, near the target share and reaches every agent', () => {
  const ids = Array.from({ length: 2000 }, (_, i) => 1000 + i)
  const got = ids.map(agentOfPlayer)
  assert.deepEqual(got, ids.map(agentOfPlayer))
  const under = got.filter(Boolean).length / ids.length
  assert.ok(Math.abs(under - SHARE_UNDER_AGENTS) < 0.04, String(under))
  assert.equal(new Set(got.filter(Boolean)).size, AGENTS.length)
})
