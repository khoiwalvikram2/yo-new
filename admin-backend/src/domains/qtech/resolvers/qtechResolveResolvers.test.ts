import test from 'node:test'
import assert from 'node:assert/strict'
import { qtechResolveResolvers, requireQtechResolveAccess } from './qtechResolveResolvers.js'

// Settling or voiding a QTech round by hand is the Super Admin's alone (owner 2026-12-14).

const superAdmin = { user: { sub: 'sa', type: 'admin' }, tenant: 't', permissions: [{ domain: 'all', actions: ['*'] }] }
const whitelabelAdmin = { user: { sub: 'wl', type: 'admin' }, tenant: 't', permissions: [{ domain: 'casino', actions: ['read', 'write'] }, { domain: 'casino.bets', actions: ['view'] }] }
const agent = { user: { sub: 'ag', type: 'agent', agentId: 'a1' }, tenant: 't', permissions: [{ domain: 'all', actions: ['*'] }] }

test('only a Super Admin passes the gate', () => {
  assert.throws(() => requireQtechResolveAccess({}), /Unauthorized/)
  assert.throws(() => requireQtechResolveAccess(whitelabelAdmin), /Forbidden/)
  assert.throws(() => requireQtechResolveAccess(agent), /Forbidden/)
  assert.doesNotThrow(() => requireQtechResolveAccess(superAdmin))
})

test('both fields refuse a whitelabel admin before reading anything', async () => {
  await assert.rejects(qtechResolveResolvers.Query.qtechGwRound(null, { playerId: '1', roundId: 'r' }, whitelabelAdmin), /Forbidden/)
  await assert.rejects(
    qtechResolveResolvers.Mutation.resolveQtechRound(null, { input: { playerId: '1', roundId: 'r', action: 'VOID', reason: 'test' } }, whitelabelAdmin),
    /Forbidden/,
  )
})

test('the mutation asks for a reason and, to settle, a payout', async () => {
  await assert.rejects(
    qtechResolveResolvers.Mutation.resolveQtechRound(null, { input: { playerId: '1', roundId: 'r', action: 'VOID', reason: ' ' } }, superAdmin),
    /reason/i,
  )
  await assert.rejects(
    qtechResolveResolvers.Mutation.resolveQtechRound(null, { input: { playerId: '1', roundId: 'r', action: 'SETTLE', reason: 'QT says so' } }, superAdmin),
    /payout/i,
  )
})
