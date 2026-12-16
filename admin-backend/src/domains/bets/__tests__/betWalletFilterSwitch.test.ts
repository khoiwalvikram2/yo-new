/**
 * A wallet filter naming the wallet of a module switched off for the caller is ignored (owner, 2026-12-12). The
 * bonus wallet belongs to bonuses, the referral bonus wallet to referrals; with that module off the panel no longer
 * offers the wallet and its filter falls back to All, and the API does the same, instead of narrowing the list to
 * nothing (a bonus wallet asked of the sports table answered no bets at all). Cash is no module's.
 *
 * No database: every `db` method throws a known error, so "read the bet table" shows as that error, and a list
 * answered empty without reading shows as an answer.
 */
import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { db, pool } from '@src/db/client.js'
import { withModulesOff, type AdminModule } from '@shared/access/adminModules.js'
import { moduleOfWallet, walletFilterOn } from '@src/domains/common/moduleAccess.js'
import { betsQueryResolvers } from '../resolvers/queries.js'
import { playersQueryResolvers } from '@src/domains/players/resolvers/queries.js'

const NO_DB = 'real database access is not allowed in this test'
const METHODS = ['select', 'insert', 'update', 'delete', 'execute', 'transaction', 'query'] as const
const originals: Record<string, unknown> = {}

before(() => {
  for (const m of METHODS) originals[m] = (db as any)[m]
})
beforeEach(() => {
  for (const m of METHODS) {
    ;(db as any)[m] =
      m === 'query'
        ? new Proxy({}, { get: () => new Proxy({}, { get: () => async () => { throw new Error(NO_DB) } }) })
        : () => {
            throw new Error(NO_DB)
          }
  }
})
after(async () => {
  for (const [m, f] of Object.entries(originals)) (db as any)[m] = f
  await pool.end().catch(() => {})
})

const wlAdmin = (off: AdminModule[]) => ({
  tenant: 'wl-wallet-off',
  whitelabel: { id: 'wl-wallet-off' },
  user: { sub: '9', type: 'admin', roles: ['Whitelabel Admin'] },
  permissions: withModulesOff(
    [
      { domain: 'sports.bets', actions: ['view'] },
      { domain: 'players.bets', actions: ['view'] },
    ],
    off
  ),
  modulesOff: off,
})

/** 'read' when the resolver went on to read a bet table, else what it answered. */
async function outcome(run: () => unknown): Promise<unknown> {
  try {
    return await run()
  } catch (e: any) {
    if (String(e?.message).includes(NO_DB)) return 'read'
    throw e
  }
}

describe('which module a wallet belongs to', () => {
  it('bonus is bonuses, the referral wallets are referrals, cash is none', () => {
    assert.equal(moduleOfWallet('bonus'), 'bonuses')
    assert.equal(moduleOfWallet('referralBonus'), 'referrals')
    assert.equal(moduleOfWallet('referral_bonus'), 'referrals')
    assert.equal(moduleOfWallet('cash'), null)
    assert.equal(moduleOfWallet(undefined), null)
  })

  it('an off wallet filter is dropped, any other kept', () => {
    assert.equal(walletFilterOn('bonus', { modulesOff: ['bonuses'] }), undefined)
    assert.equal(walletFilterOn('referralBonus', { modulesOff: ['referrals'] }), undefined)
    assert.equal(walletFilterOn('bonus', { modulesOff: ['referrals'] }), 'bonus')
    assert.equal(walletFilterOn('cash', { modulesOff: ['bonuses', 'referrals'] }), 'cash')
    assert.equal(walletFilterOn('bonus', { modulesOff: [] }), 'bonus')
  })
})

describe('the Bet List with a bonus wallet filter', () => {
  it('while bonuses are off: the filter is ignored and the sports bets are read', async () => {
    const got = await outcome(() =>
      betsQueryResolvers.betsPage(null, { domain: 'SPORTS', filters: { walletType: 'bonus' } } as any, wlAdmin(['bonuses']))
    )
    assert.equal(got, 'read', `the off wallet narrowed the list to ${JSON.stringify(got)}`)
  })

  it('while bonuses are on: the filter holds (no sports bet is paid from the bonus wallet)', async () => {
    const got = await outcome(() =>
      betsQueryResolvers.betsPage(null, { domain: 'SPORTS', filters: { walletType: 'bonus' } } as any, wlAdmin([]))
    )
    assert.deepEqual(got, { items: [], total: 0 })
  })

  it('the totals ignore it too while bonuses are off', async () => {
    const got = await outcome(() =>
      (betsQueryResolvers as any).betsPageTotals(null, { filters: { walletType: 'bonus' } }, wlAdmin(['bonuses']))
    )
    assert.equal(got, 'read', `the off wallet zeroed the totals: ${JSON.stringify(got)}`)
  })
})

describe("a player's Bets with a referral bonus wallet filter", () => {
  it('while referrals are off: the filter is ignored and the sports bets are read', async () => {
    const got = await outcome(() =>
      (playersQueryResolvers as any).playerBets(
        null,
        { playerId: '42', filter: { product: 'sports', walletType: 'referralBonus' } },
        wlAdmin(['referrals'])
      )
    )
    assert.equal(got, 'read', `the off wallet narrowed the list to ${JSON.stringify(got)}`)
  })
})
