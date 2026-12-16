/**
 * Agents and the users-domain player mutations, and the admin createPlayer path.
 *
 * The users-domain mutations that act on one player (status, betting flags,
 * bonus eligibility, VIP tier, password-reset flag, withdrawal lock, remark,
 * force logout, limits, wallet) checked only a permission and the tenant.
 * Agents hold those permissions through flat `users:write`, so any agent could
 * act on any player in its whitelabel. They now run the same agent -> player
 * guard as the players-domain mutations (closure-table subtree plus
 * referral-linked players).
 *
 * The admin createPlayer path refused a credit limit of 0 for AGENT_CREDIT,
 * looked the owning agent up across tenants, and deducted the agent's credit
 * outside the player's transaction without a lock.
 *
 * No test here reaches the database: the pg pool is replaced by a tripwire,
 * and the creation transaction by a fake that records what would be written.
 */
import { describe, it, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'
import { pool, db } from '@src/db/client.js'
import { PlayerAuthService } from '@src/domains/players/services/PlayerAuthService.js'
import { UserTargetReader } from '@src/domains/common/userTarget.js'
import { AgentsRepo } from '@/repos/agents/AgentsRepo.js'
import { ChipRepo } from '@/repos/agents/ChipRepo.js'
import { deriveAgentPermissions } from '@src/domains/agents/services/AgentPermissionsService.js'
import { usersMutationResolvers } from '../resolvers/mutations.js'
import { usersQueryResolvers } from '../resolvers/queries.js'
import * as createPlayerRules from '../resolvers/createPlayerRules.js'
import {
  resolveOwningAgentForCreate,
  type OwningAgentRow,
} from '../resolvers/createPlayerRules.js'

const TENANT = 'w2-test-tenant'
const AGENT_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_AGENT_ID = '22222222-2222-4222-8222-222222222222'
const OWN_PLAYER = 101
const OUTSIDE_PLAYER = 999

let dbTouches = 0

function agentCtx(overrides: Record<string, unknown> = {}) {
  return {
    tenant: TENANT,
    user: { type: 'agent', agentId: AGENT_ID, sub: AGENT_ID, isReadOnly: false, ...overrides },
    permissions: deriveAgentPermissions(['sports', 'casino', 'matka']),
  }
}

function adminCtx() {
  return {
    tenant: TENANT,
    user: { sub: '1', roles: ['Whitelabel Admin'] },
    permissions: [{ domain: 'all', actions: ['*'] }],
  }
}

/** A drizzle-shaped chain whose every call returns itself and which awaits to `result`. */
function chain(result: unknown): any {
  return new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === 'then') return (res: any, rej: any) => Promise.resolve(result).then(res, rej)
      return () => chain(result)
    },
    apply() {
      return chain(result)
    },
  })
}

/** A transaction stand-in: reads return nothing; the first insert is recorded and aborts the transaction. */
function fakeTx(inserts: Array<{ table: unknown; values: any }>) {
  return {
    select: () => chain([]),
    update: () => chain([]),
    execute: async () => ({ rows: [] }),
    insert: (table: unknown) => ({
      values: (values: any) => {
        inserts.push({ table, values })
        throw new Error('CAPTURED_INSERT')
      },
    }),
  }
}

beforeEach(() => {
  dbTouches = 0
  // Tripwire: anything that would reach PostgreSQL fails loudly instead.
  mock.method(pool as any, 'query', async () => {
    dbTouches++
    throw new Error('DB_TOUCHED')
  })
  mock.method(pool as any, 'connect', async () => {
    dbTouches++
    throw new Error('DB_TOUCHED')
  })
  // The agent's player scope: players 101 and 102 only.
  mock.method(PlayerAuthService.prototype, 'getAgentPlayerIds', async () => [OWN_PLAYER, 102])
  // The target check (common/userTarget.ts) reads the account once the agent's scope has passed: a player of
  // this tenant, holding no staff role, so the call goes on to the write.
  mock.method(UserTargetReader.prototype, 'read', async () => ({ tenant: TENANT, roles: [], platformAccount: false }))
})

afterEach(() => {
  mock.restoreAll()
})

const call = (name: string, args: any, ctx: any) => (usersMutationResolvers as any)[name](null, args, ctx)

const PLAYER_MUTATIONS: Array<[string, (id: string) => any]> = [
  ['setUserDomainBets', (id) => ({ id, sports: false })],
  ['setUserBonusAllowed', (id) => ({ id, allow: false })],
  ['setUserStatus', (id) => ({ id, status: 'SUSPENDED' })],
  ['setRequirePasswordReset', (id) => ({ id, require: true })],
  ['setWithdrawalLock', (id) => ({ id, lock: true })],
  ['updatePlayerRemark', (id) => ({ userId: id, remark: 'note' })],
  ['forceLogoutUser', (id) => ({ id })],
  ['upsertPlayerLimits', (id) => ({ input: { userId: id, dailyStakeLimit: 100 } })],
  ['adjustWallet', (id) => ({ userId: id, amount: 100 })],
]

describe('users-domain player mutations, agent callers', () => {
  for (const [name, args] of PLAYER_MUTATIONS) {
    it(`${name}: refuses a player outside the agent's subtree before touching the database`, async () => {
      await assert.rejects(() => call(name, args(String(OUTSIDE_PLAYER)), agentCtx()), /Unauthorized/)
      assert.equal(dbTouches, 0, `${name} reached the database for a player it may not act on`)
    })

    it(`${name}: lets the agent through to its own player`, async () => {
      await assert.rejects(
        () => call(name, args(String(OWN_PLAYER)), agentCtx()),
        (err: Error) => !/Unauthorized/.test(err.message),
      )
    })
  }

  it('setUserVipTier: agents are refused for any player, their own included, before the database', async () => {
    // A tier decides deposit methods and limits; the drawer never offered it to agents.
    for (const id of [OWN_PLAYER, OUTSIDE_PLAYER]) {
      await assert.rejects(() => call('setUserVipTier', { id: String(id), vipTierId: '00000000-0000-4000-8000-000000000001' }, agentCtx()),
        /Agents cannot set player VIP tiers/)
    }
    assert.equal(dbTouches, 0)
  })

  it('the guard is a no-op for admins (the tenant filter scopes them)', async () => {
    const scope = mock.method(PlayerAuthService.prototype, 'getAgentPlayerIds', async () => [])
    await assert.rejects(
      () => call('setUserStatus', { id: String(OUTSIDE_PLAYER), status: 'SUSPENDED' }, adminCtx()),
      (err: Error) => !/Unauthorized/.test(err.message),
    )
    assert.equal(scope.mock.callCount(), 0)
  })

  it('adjustWallet: a CREDIT agent cannot mint cash from the whitelabel pool, even for its own player', async () => {
    mock.method(AgentsRepo.prototype, 'findById', async () => ({ id: AGENT_ID, schemeType: 'CREDIT', tenantId: TENANT }) as any)
    await assert.rejects(
      () => call('adjustWallet', { userId: String(OWN_PLAYER), amount: 500 }, agentCtx()),
      /Agents cannot adjust player balances directly/,
    )
    assert.equal(dbTouches, 0)
  })
})

describe('createPlayer rules (admin path)', () => {
  it('has no credit-limit rule any more: a credit player has no credit reference (migration 0028)', () => {
    assert.equal('normalizeCreditLimit' in createPlayerRules, false)
  })

  const repoWith = (rows: OwningAgentRow[]) => ({
    async findByIdScoped(id: string, tenantId: string) {
      return rows.find((r) => r.id === id && r.tenantId === tenantId) ?? null
    },
  })
  const credit = (over: Partial<OwningAgentRow> = {}): OwningAgentRow => ({
    id: AGENT_ID,
    tenantId: TENANT,
    schemeType: 'CREDIT',
    status: 'ACTIVE',
    allowedDomains: ['sports'],
    ...over,
  })

  it('refuses an agent from another tenant', async () => {
    const repo = repoWith([credit({ tenantId: 'another-whitelabel' })])
    await assert.rejects(() => resolveOwningAgentForCreate(repo, AGENT_ID, TENANT, 'AGENT_CREDIT'), /Agent not found/)
  })

  it('refuses an agent that is not ACTIVE', async () => {
    const repo = repoWith([credit({ status: 'SUSPENDED' })])
    await assert.rejects(() => resolveOwningAgentForCreate(repo, AGENT_ID, TENANT, 'AGENT_CREDIT'), /not active/)
  })

  it('refuses a scheme that does not match the player type', async () => {
    const repo = repoWith([credit({ schemeType: 'SHARING' })])
    await assert.rejects(
      () => resolveOwningAgentForCreate(repo, AGENT_ID, TENANT, 'AGENT_CREDIT'),
      /AGENT_CREDIT players can only be created under CREDIT agents/,
    )
  })

  it('accepts an ACTIVE agent of the right scheme in the caller tenant', async () => {
    const agent = await resolveOwningAgentForCreate(repoWith([credit()]), AGENT_ID, TENANT, 'AGENT_CREDIT')
    assert.equal(agent.id, AGENT_ID)
  })
})

describe('createPlayer resolver (admin path)', () => {
  const baseInput = {
    name: 'W2 Test',
    phone: '9000000001',
    password: 'longenough1',
    playerType: 'AGENT_CREDIT',
    agentId: AGENT_ID,
  }

  beforeEach(() => {
    mock.method((db as any).query.appConfigs, 'findFirst', async () => null)
    mock.method(AgentsRepo.prototype, 'getCreditFields', async () => ({
      creditUsed: 0, creditAvailable: 1000, creditAlertThreshold: 80,
      settlementBalance: 0, settlementBalanceSports: 0, settlementBalanceCasino: 0, settlementBalanceMatka: 0,
    }))
  })

  it('refuses agent callers, who have createPlayerForAgent', async () => {
    await assert.rejects(() => call('createPlayer', { input: { ...baseInput } }, agentCtx()), /createPlayerForAgent/)
    assert.equal(dbTouches, 0)
  })

  it('refuses an owning agent from another tenant', async () => {
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) =>
      ({ id, tenantId: 'another-whitelabel', schemeType: 'CREDIT', status: 'ACTIVE', allowedDomains: ['sports'] }) as any,
    )
    await assert.rejects(
      () => call('createPlayer', { input: { ...baseInput, agentId: OTHER_AGENT_ID } }, adminCtx()),
      /Agent not found/,
    )
    assert.equal(dbTouches, 0)
  })

  it('creates an AGENT_CREDIT player with no credit reference and allocates nothing from the agent', async () => {
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) =>
      ({ id, tenantId: TENANT, schemeType: 'CREDIT', status: 'ACTIVE', allowedDomains: ['sports', 'casino'] }) as any,
    )
    // Nothing to allocate from: AgentsRepo no longer has the credit-line writer (lockAndUpdateCredit).
    assert.equal((AgentsRepo.prototype as any).lockAndUpdateCredit, undefined)
    const inserts: Array<{ table: unknown; values: any }> = []
    mock.method(db as any, 'transaction', async (cb: (tx: any) => Promise<unknown>) => cb(fakeTx(inserts)))

    await assert.rejects(
      // A stray creditLimit (the GraphQL input no longer has the field) never reaches the insert.
      () => call('createPlayer', { input: { ...baseInput, creditLimit: 500, matkaBetAllowed: true, matkaVisible: true } }, adminCtx()),
      /CAPTURED_INSERT/,
    )
    assert.equal(inserts.length, 1)
    const row = inserts[0].values
    assert.equal(row.playerType, 'AGENT_CREDIT')
    assert.equal(row.agentId, AGENT_ID)
    assert.equal('creditLimit' in row, false, 'users.credit_limit is gone (migration 0028)')
    // The agent has no matka, so the admin's matka toggles are capped off.
    assert.equal(row.matkaBetAllowed, false)
    assert.equal(row.matkaVisible, false)
    assert.equal(row.sportsBetAllowed, true)
  })

  it("opening chips lock the player's agent first, on the creation transaction", async () => {
    // Spec 2026-11-02 §4.4: openingChips is a deposit from the agent. There is no credit reference (migration 0028).
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) =>
      ({ id, tenantId: TENANT, schemeType: 'CREDIT', status: 'ACTIVE', allowedDomains: ['sports'] }) as any,
    )
    // Every agent above it is ACTIVE.
    const uplineRead = mock.method(AgentsRepo.prototype, 'findRestrictingAncestor', async () => null)
    const order: string[] = []
    const inserts: Array<{ table: unknown; values: any }> = []
    let txSeen: unknown = null
    const lock = mock.method(ChipRepo.prototype, 'lockAgent', async (tx: unknown, agentId: string) => {
      order.push('lock')
      assert.equal(tx, txSeen, 'the parent lock must run on the creation transaction')
      return { id: agentId, tenantId: TENANT, schemeType: 'CREDIT', status: 'ACTIVE', parentAgentId: null, chipBalance: 1000, username: 'agent' } as any
    })
    mock.method(db as any, 'transaction', async (cb: (tx: any) => Promise<unknown>) => {
      const tx = fakeTx(inserts)
      const insert = tx.insert
      tx.insert = (table: unknown) => {
        order.push('insert')
        return insert(table)
      }
      txSeen = tx
      return cb(tx)
    })

    await assert.rejects(() => call('createPlayer', { input: { ...baseInput, openingChips: 100 } }, adminCtx()), /CAPTURED_INSERT/)
    assert.equal(lock.mock.callCount(), 1)
    assert.equal(lock.mock.calls[0].arguments[1], AGENT_ID)
    assert.deepEqual(order, ['lock', 'insert'])
    assert.equal('creditLimit' in inserts[0].values, false, 'no credit reference on the insert')
    assert.equal(inserts[0].values.creditAvailable, '0', 'credit_available is retired with the credit-limit model')
    assert.deepEqual(uplineRead.mock.calls.map((c) => c.arguments[0]), [AGENT_ID], "the agent's upline is read once")
  })

  it("refuses an AGENT_CREDIT player's opening chips while its agent's upline is suspended, before anything is written", async () => {
    // Owner decision 1: the agent below a suspended upline cannot move its chips itself, so the admin does not.
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) =>
      ({ id, tenantId: TENANT, schemeType: 'CREDIT', status: 'ACTIVE', allowedDomains: ['sports'], username: 'subagent' }) as any,
    )
    mock.method(AgentsRepo.prototype, 'findRestrictingAncestor', async () => ({ id: OTHER_AGENT_ID, username: 'rootagent', status: 'SUSPENDED' }))
    const transaction = mock.method(db as any, 'transaction', async () => {
      throw new Error('the creation transaction must not start')
    })
    await assert.rejects(
      () => call('createPlayer', { input: { ...baseInput, openingChips: 100 } }, adminCtx()),
      (err: any) => {
        assert.equal(err?.code, 'NOT_ACTIVE')
        assert.equal(err?.message, "Opening chips: Chips cannot be deposited while agent subagent's upline rootagent is suspended")
        return true
      },
    )
    assert.equal(transaction.mock.callCount(), 0)
    assert.equal(dbTouches, 0)
  })

  it('refuses opening chips for a player that is not a credit player, before anything is written', async () => {
    await assert.rejects(
      () => call('createPlayer', { input: { name: 'Regular', phone: '9000000003', password: 'longenough1', openingChips: 10 } }, adminCtx()),
      /Opening chips can only be given to credit players/,
    )
    assert.equal(dbTouches, 0)
  })

  // Owner, 2026-11-18: the create form no longer asks for betting controls. A new player starts with its
  // upline's: the owning agent's domains, or, with no agent, every game the whitelabel has switched on.
  const regularInput = { name: 'Regular', username: 'regular1', phone: '9000000004', password: 'longenough1' }
  const captureCreate = async (input: Record<string, unknown>) => {
    const inserts: Array<{ table: unknown; values: any }> = []
    mock.method(db as any, 'transaction', async (cb: (tx: any) => Promise<unknown>) => cb(fakeTx(inserts)))
    await assert.rejects(() => call('createPlayer', { input }, adminCtx()), /CAPTURED_INSERT/)
    return inserts[0].values
  }
  const flagsOf = (row: any) => ({
    sportsVisible: row.sportsVisible, sportsBetAllowed: row.sportsBetAllowed,
    casinoVisible: row.casinoVisible, casinoBetAllowed: row.casinoBetAllowed,
    matkaVisible: row.matkaVisible, matkaBetAllowed: row.matkaBetAllowed,
  })

  it('a player with no agent starts with every game the whitelabel has switched on, matka included', async () => {
    mock.method((db as any).query.appConfigs, 'findFirst', async () => ({ sportsEnabled: true, casinoEnabled: true, matkaEnabled: true }))
    assert.deepEqual(flagsOf(await captureCreate({ ...regularInput })), {
      sportsVisible: true, sportsBetAllowed: true, casinoVisible: true, casinoBetAllowed: true, matkaVisible: true, matkaBetAllowed: true,
    })
  })

  it('a game the whitelabel has switched off is off for its new player', async () => {
    mock.method((db as any).query.appConfigs, 'findFirst', async () => ({ sportsEnabled: true, casinoEnabled: false, matkaEnabled: true }))
    assert.deepEqual(flagsOf(await captureCreate({ ...regularInput })), {
      sportsVisible: true, sportsBetAllowed: true, casinoVisible: false, casinoBetAllowed: false, matkaVisible: true, matkaBetAllowed: true,
    })
  })

  it("an agent's player starts with exactly that agent's domains when the form sends no controls", async () => {
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) =>
      ({ id, tenantId: TENANT, schemeType: 'CREDIT', status: 'ACTIVE', allowedDomains: ['matka'] }) as any,
    )
    assert.deepEqual(flagsOf(await captureCreate({ ...baseInput, username: 'agentplayer1' })), {
      sportsVisible: false, sportsBetAllowed: false, casinoVisible: false, casinoBetAllowed: false, matkaVisible: true, matkaBetAllowed: true,
    })
  })

  // Owner, 2026-11-18: usernames are small letters and digits only.
  it('stores the username trimmed and in small letters', async () => {
    const row = await captureCreate({ ...regularInput, username: '  Rahul99 ' })
    assert.equal(row.username, 'rahul99')
  })

  it('refuses a username with a space, an underscore or any other character, before anything is written', async () => {
    const transaction = mock.method(db as any, 'transaction', async () => {
      throw new Error('the creation transaction must not start')
    })
    for (const username of ['rahul kumar', 'rahul_99', 'rahul.99', 'rahul-99']) {
      await assert.rejects(
        () => call('createPlayer', { input: { ...regularInput, username } }, adminCtx()),
        /Username can only contain small letters and numbers/,
        username,
      )
    }
    await assert.rejects(() => call('createPlayer', { input: { ...regularInput, username: 'ab' } }, adminCtx()), /Username must be at least 3 characters/)
    assert.equal(transaction.mock.callCount(), 0)
    assert.equal(dbTouches, 0)
  })

  // Owner, 2026-11-18: a CREDIT agent's player is created without a phone and signs in with its username.
  it("a CREDIT agent's player needs no phone: it is stored as NULL, never an empty string", async () => {
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) =>
      ({ id, tenantId: TENANT, schemeType: 'CREDIT', status: 'ACTIVE', allowedDomains: ['sports'] }) as any,
    )
    const { phone: _phone, ...noPhone } = baseInput
    for (const phone of [undefined, null, '', '   ']) {
      const row = await captureCreate({ ...noPhone, username: 'creditplayer1', ...(phone === undefined ? {} : { phone }) })
      assert.equal(row.playerType, 'AGENT_CREDIT')
      assert.ok(row.phone === null, `phone ${JSON.stringify(phone)} is stored as NULL, got ${JSON.stringify(row.phone)}`)
    }
    // One that is given is still kept.
    const withPhone = await captureCreate({ ...baseInput, username: 'creditplayer2' })
    assert.equal(withPhone.phone, '9000000001')
  })

  it('a player without a phone signs in with its username, so that username must be given, not generated', async () => {
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) =>
      ({ id, tenantId: TENANT, schemeType: 'CREDIT', status: 'ACTIVE', allowedDomains: ['sports'] }) as any,
    )
    const transaction = mock.method(db as any, 'transaction', async () => {
      throw new Error('the creation transaction must not start')
    })
    const { phone: _phone, ...noPhone } = baseInput
    await assert.rejects(
      () => call('createPlayer', { input: { ...noPhone } }, adminCtx()),
      /Username is required for a player without a phone number/,
    )
    assert.equal(transaction.mock.callCount(), 0)
  })

  it('every other player type still needs a phone, before anything is written', async () => {
    // The owning agent is on the scheme its player's type asks for, so the phone is the only thing missing.
    let scheme = 'SHARING'
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) =>
      ({ id, tenantId: TENANT, schemeType: scheme, status: 'ACTIVE', allowedDomains: ['sports'] }) as any,
    )
    const transaction = mock.method(db as any, 'transaction', async () => {
      throw new Error('the creation transaction must not start')
    })
    const noPhone = { name: 'No Phone', username: 'nophone1', password: 'longenough1' }
    const others: Array<[string, Record<string, unknown>]> = [
      ['SHARING', {}], ['SHARING', { playerType: 'REGULAR' }], ['SHARING', { playerType: 'WHITELABEL_CREDIT' }],
      ['SHARING', { playerType: 'SHARING_AGENT_PLAYER', agentId: AGENT_ID }], ['COMMISSION', { playerType: 'COMMISSION_AGENT_PLAYER', agentId: AGENT_ID }],
    ]
    for (const [agentScheme, extra] of others) {
      scheme = agentScheme
      await assert.rejects(() => call('createPlayer', { input: { ...noPhone, ...extra } }, adminCtx()), /Phone number is required/, JSON.stringify(extra))
      await assert.rejects(() => call('createPlayer', { input: { ...noPhone, ...extra, phone: '  ' } }, adminCtx()), /Phone number is required/, JSON.stringify(extra))
    }
    assert.equal(transaction.mock.callCount(), 0)
    assert.equal(dbTouches, 0)
  })

  it('still generates a username, one that passes the same rules, for a caller that gives none', async () => {
    const row = await captureCreate({ name: 'Regular', phone: '9000000005', password: 'longenough1' })
    assert.match(row.username, /^[a-z0-9]{12}$/)
  })
})

describe('checkUsernameAvailable (the create form asks as the username field is left)', () => {
  const ask = (args: any, ctx: any) => (usersQueryResolvers as any).checkUsernameAvailable(null, args, ctx)
  /** Stands in for the one read the answer needs, and keeps the WHERE it was asked with. */
  const useLookup = (rows: Array<{ id: number }>) => {
    const wheres: any[] = []
    mock.method(db as any, 'select', () => ({
      from: () => ({
        where: (where: unknown) => {
          wheres.push(where)
          return { limit: async () => rows }
        },
      }),
    }))
    return wheres
  }
  const paramsOf = (where: unknown) => new PgDialect().sqlToQuery(where as any).params

  it('is refused to a caller who cannot create players, before the database', async () => {
    const lookups = useLookup([])
    const noCreate = { tenant: TENANT, user: { sub: '7', roles: ['Support'] }, permissions: [{ domain: 'players', actions: ['read'] }] }
    await assert.rejects(() => ask({ username: 'rahul99' }, noCreate))
    await assert.rejects(() => ask({ username: 'rahul99' }, { tenant: TENANT }))
    assert.equal(lookups.length, 0)
    assert.equal(dbTouches, 0)
  })

  it('answers a name that breaks the rules without looking it up', async () => {
    const lookups = useLookup([])
    assert.deepEqual(await ask({ username: 'rahul kumar' }, adminCtx()), { available: false, message: 'Username can only contain small letters and numbers' })
    assert.deepEqual(await ask({ username: 'ab' }, adminCtx()), { available: false, message: 'Username must be at least 3 characters' })
    assert.deepEqual(await ask({ username: '  ' }, adminCtx()), { available: false, message: 'Username is required' })
    assert.equal(lookups.length, 0)
  })

  it("looks the name up in the admin's whitelabel, in small letters", async () => {
    const lookups = useLookup([])
    assert.deepEqual(await ask({ username: ' Rahul99 ' }, adminCtx()), { available: true, message: null })
    assert.equal(lookups.length, 1)
    assert.deepEqual(paramsOf(lookups[0]), [TENANT, 'rahul99'])
  })

  it('takes no excludeUserId: a create form has no player to leave out, and it would map a name to an id', async () => {
    const lookups = useLookup([])
    await ask({ username: 'rahul99', excludeUserId: 55 }, adminCtx())
    assert.deepEqual(paramsOf(lookups[0]), [TENANT, 'rahul99'])
  })

  it("a name of digits only that is another player's phone is taken: it would sign in as that player's phone", async () => {
    // Two reads: the name among usernames (free), then among phones (taken).
    let reads = 0
    mock.method(db as any, 'select', () => ({
      from: () => ({
        where: () => {
          reads += 1
          const rows = reads === 1 ? [] : [{ id: 77 }]
          return { limit: async () => rows, then: (res: any, rej: any) => Promise.resolve(rows).then(res, rej) }
        },
      }),
    }))
    assert.deepEqual(await ask({ username: '9876543210' }, adminCtx()), { available: false, message: 'This username is already taken' })
    assert.equal(reads, 2)
  })

  it('says so when the name is already taken', async () => {
    useLookup([{ id: 55 }])
    assert.deepEqual(await ask({ username: 'rahul99' }, adminCtx()), { available: false, message: 'This username is already taken' })
  })

  it("an agent's check runs in the agent's own whitelabel, the one its new player is created in", async () => {
    mock.method(AgentsRepo.prototype, 'findById', async (id: string) => ({ id, tenantId: 'agent-whitelabel' }) as any)
    const lookups = useLookup([])
    assert.deepEqual(await ask({ username: 'rahul99' }, agentCtx()), { available: true, message: null })
    assert.deepEqual(paramsOf(lookups[0]), ['agent-whitelabel', 'rahul99'])
  })
})

describe('agent hierarchy reads, agent callers', () => {
  // ROOT -> SELF -> CHILD, and ROOT -> SIBLING. The caller is SELF.
  const ROOT = '44444444-4444-4444-8444-444444444444'
  const SIBLING = '55555555-5555-4555-8555-555555555555'
  const CHILD = '66666666-6666-4666-8666-666666666666'
  const SELF = AGENT_ID
  const tree = [
    { id: ROOT, parentAgentId: null, username: 'root', levelIndex: 1, phone: '1' },
    { id: SELF, parentAgentId: ROOT, username: 'self', levelIndex: 2, phone: '2' },
    { id: CHILD, parentAgentId: SELF, username: 'child', levelIndex: 3, phone: '3' },
    { id: SIBLING, parentAgentId: ROOT, username: 'sibling', levelIndex: 2, phone: '4' },
  ]
  const descendants: Record<string, string[]> = { [ROOT]: [ROOT, SELF, CHILD, SIBLING], [SELF]: [SELF, CHILD], [CHILD]: [CHILD], [SIBLING]: [SIBLING] }

  beforeEach(() => {
    mock.method(AgentsRepo.prototype, 'list', async () => tree as any)
    mock.method(AgentsRepo.prototype, 'getDescendantIds', async (id: string) => descendants[id] ?? [id])
  })

  const q = (name: string, args: any, ctx: any) => (usersQueryResolvers as any)[name](null, args, ctx)

  it('agentsHierarchy returns only the caller subtree, rooted at the caller', async () => {
    const res = await q('agentsHierarchy', {}, agentCtx())
    assert.equal(res.length, 1)
    assert.equal(res[0].id, SELF)
    assert.deepEqual(res[0].children.map((c: any) => c.id), [CHILD])
  })

  it('agentsHierarchy still returns the whole tenant tree to an admin', async () => {
    const res = await q('agentsHierarchy', {}, adminCtx())
    assert.equal(res.length, 1)
    assert.equal(res[0].id, ROOT)
    assert.equal(res[0].children.length, 2)
  })

  it('agentExclusionImpact refuses an agent outside the caller subtree', async () => {
    await assert.rejects(() => q('agentExclusionImpact', { agentId: SIBLING }, agentCtx()), /outside your hierarchy/)
    await assert.rejects(() => q('agentExclusionImpact', { agentId: ROOT }, agentCtx()), /outside your hierarchy/)
  })

  it('agentExclusionImpact answers for an agent inside the caller subtree', async () => {
    const res = await q('agentExclusionImpact', { agentId: CHILD }, agentCtx())
    assert.deepEqual(res.descendantAgentIds, [CHILD])
    assert.deepEqual(res.playerIds, [String(OWN_PLAYER), '102'])
  })
})
