/**
 * The whitelabel's own pool, platform sharing terms and platform settlement balance while the whitelabel has
 * agents switched off (owner, 2026-12-10: overall money stays). Those reads are gated on agent-module domains
 * (credit.management, agents.credit, agents.sharing), but the money is the whitelabel's own with the platform,
 * so switching agents off must not refuse them; the topbar wallet reads them for every Whitelabel Admin.
 * The settlement centre (its root agents' settlements) is agents' and stays refused.
 *
 * No database: every `db` method throws a known error, so "got past the gate" shows as that error.
 */
import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { db, pool } from '@src/db/client.js'
import { withModulesOff } from '@shared/access/adminModules.js'
import { commonQueryResolvers } from '../resolvers/queries.js'
import { commonResolvers } from '../resolvers/index.js'
import { guardSubscriptions } from '../guardSubscriptions.js'

const NO_DB = 'real database access is not allowed in this test'
const METHODS = ['select', 'insert', 'update', 'delete', 'execute', 'transaction'] as const
const originals: Record<string, unknown> = {}

before(() => {
  for (const m of METHODS) originals[m] = (db as any)[m]
})
beforeEach(() => {
  for (const m of METHODS) {
    ;(db as any)[m] = () => {
      throw new Error(NO_DB)
    }
  }
})
after(async () => {
  for (const [m, f] of Object.entries(originals)) (db as any)[m] = f
  await pool.end().catch(() => {})
})

/** A Whitelabel Admin of `wl` with the wallet's standing, and these modules off. */
function wlAdmin(off: string[], perms = [
  { domain: 'credit.management', actions: ['view'] },
  { domain: 'agents.sharing', actions: ['view'] },
  { domain: 'settlements.center', actions: ['view'] },
]) {
  return {
    user: { sub: '9', type: 'admin', roles: ['Whitelabel Admin'] },
    tenant: 'wl',
    whitelabel: { id: 'wl' },
    permissions: withModulesOff(perms, off as any),
    modulesOff: off,
  }
}

/** Runs a resolver and says whether it got past its gate (reached the database). */
async function reachesData(run: () => unknown): Promise<boolean> {
  try {
    await run()
    return true
  } catch (e: any) {
    if (String(e?.message).includes(NO_DB)) return true
    if (/Forbidden|switched off|Unauthorized/i.test(String(e?.message))) return false
    throw e
  }
}

describe('the whitelabel pool while agents are off', () => {
  test('myWhitelabelCredit is still answered', async () => {
    const ok = await reachesData(() => commonQueryResolvers.myWhitelabelCredit(null, {}, wlAdmin(['agents'])))
    assert.equal(ok, true, 'myWhitelabelCredit was refused while agents are off')
  })

  test('myWhitelabelSharing is still answered', async () => {
    const ok = await reachesData(() => commonQueryResolvers.myWhitelabelSharing(null, {}, wlAdmin(['agents'])))
    assert.equal(ok, true, 'myWhitelabelSharing was refused while agents are off')
  })

  test("the Whitelabel type's money fields still answer", async () => {
    const root = { id: 'wl', creditLimit: 1000, settlementBalance: 25 }
    const ctx = wlAdmin(['agents'])
    assert.equal(await (commonResolvers as any).Whitelabel.creditLimit(root, {}, ctx), 1000)
    assert.equal((commonResolvers as any).Whitelabel.settlementBalance(root, {}, ctx), 25)
  })

  test('the pool stream can still be opened', () => {
    const guarded = guardSubscriptions({ whitelabelCreditUpdated: { subscribe: () => 'open' } }) as any
    assert.equal(guarded.whitelabelCreditUpdated.subscribe(null, {}, wlAdmin(['agents']), null), 'open')
  })

  test('the settlement centre read stays refused (it lists agents)', async () => {
    const ok = await reachesData(() => commonQueryResolvers.myWhitelabelSettlements(null, {}, wlAdmin(['agents'])))
    assert.equal(ok, false, 'myWhitelabelSettlements was answered while agents are off')
  })

  test('without the standing it is still refused', async () => {
    const ok = await reachesData(() =>
      commonQueryResolvers.myWhitelabelCredit(null, {}, wlAdmin(['agents'], [{ domain: 'players', actions: ['view'] }]))
    )
    assert.equal(ok, false, 'myWhitelabelCredit was answered without credit.management')
  })
})
