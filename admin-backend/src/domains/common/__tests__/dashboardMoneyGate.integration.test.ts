/**
 * The dashboard's money gate at the resolvers (dashboard rethink, Review Focus 1): a role that reaches the dashboard
 * but holds no finance or reporting rights (Customer Support) gets the counts and no money from every mixed query,
 * and is refused by the queries that are all money. Reads demo-club on DATABASE_URL; writes nothing. QueryCache is
 * stubbed: its ioredis client has no close and would keep the process alive.
 *   DATABASE_URL=… node --test --import tsx src/domains/common/__tests__/dashboardMoneyGate.integration.test.ts
 */
import { after, before, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'

const TENANT = 'demo-club'
const range = { dateRange: { dateFrom: '2026-11-30T18:30:00.000Z', dateTo: '2026-12-16T18:29:59.999Z' } }

const ctx = (...pairs: Array<[string, string]>) => ({
  user: { sub: '1', name: 'Staff', roles: ['Staff'], type: 'admin' },
  permissions: pairs.map(([domain, action]) => ({ domain, actions: [action] })),
  tenant: TENANT,
  whitelabel: { id: TENANT },
  request: { headers: {} },
  loaders: {},
})
const support = () => ctx(['overview.dashboard', 'view'], ['players.list', 'view'], ['payments.withdrawals', 'view'])
const finance = () => ctx(['overview.dashboard', 'view'], ['finance', 'read'])

type Resolver = (parent: unknown, args: unknown, context: unknown, info?: unknown) => Promise<any>
let Query: Record<string, Resolver> = {}

before(async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL must be set')
  const { domainResolvers } = await import('@src/domains/index.js')
  Query = (domainResolvers as unknown as Record<string, Record<string, Resolver>>).Query
  // realtimeSnapshot's live cache: its ioredis client has no close and would keep this process alive.
  const { QueryCache } = await import('@src/services/QueryCache.js')
  mock.method(QueryCache, 'getLive', async () => null)
  mock.method(QueryCache, 'setLive', async () => {})
})

after(async () => {
  const { closeRedisEmitter } = await import('@src/realtime/redisPubsub.js')
  await closeRedisEmitter()
  const { pool } = await import('@src/db/client.js')
  await pool.end().catch(() => {})
})

describe('a dashboard role without money rights', () => {
  for (const name of ['overviewKPIs', 'dashboardTrendSeries', 'dashboardTrends', 'dashboardFinancialInsights']) {
    it(`is refused by ${name}, which is all money`, async () => {
      await assert.rejects(Query[name](undefined, range, support()), /dashboard money needs finance or reporting access/)
    })
  }

  it('gets dashboardOperations with its counts and every money figure null', async () => {
    const { OPERATIONS_MONEY, OPERATIONS_COUNTS } = await import('@/services/dashboardOperationsParts.js')
    const ops = await Query.dashboardOperations(undefined, range, support())
    assert.equal(ops.money, false)
    for (const key of OPERATIONS_MONEY) assert.equal(ops[key], null, key)
    for (const key of OPERATIONS_COUNTS) assert.equal(typeof ops[key], 'number', key)
    assert.ok(ops.oldestPendingWithdrawalAt === null || !isNaN(Date.parse(ops.oldestPendingWithdrawalAt)))
  })

  it('gets realtimeSnapshot with its counts and the last hour money null', async () => {
    const snap = await Query.realtimeSnapshot(undefined, {}, support())
    assert.equal(snap.money, false)
    assert.equal(snap.depositsLastHour, null)
    assert.equal(snap.withdrawalsLastHour, null)
    assert.equal(typeof snap.activePlayers, 'number')
    assert.equal(typeof snap.activeBets, 'number')
  })
})

describe('dashboardPace for a dashboard role without money rights', () => {
  it('answers money false, null money and the counts', async () => {
    const { PACE_MONEY } = await import('@/services/dashboardPaceService.js')
    const pace = await Query.dashboardPace(undefined, { ...range, bucket: 'DAY' }, support())
    assert.equal(pace.money, false)
    for (const key of PACE_MONEY) assert.equal(pace.current.totals[key], null, key)
    assert.equal(typeof pace.current.totals.bets, 'number')
    const paid = await Query.dashboardPace(undefined, { ...range, bucket: 'DAY' }, finance())
    assert.equal(paid.money, true)
    assert.equal(typeof paid.current.totals.ngr, 'number')
  })
})

describe('dashboardWhitelabels', () => {
  const superAdmin = (mode: 'core' | 'whitelabel') => ({
    ...ctx(['all', '*']), user: { sub: '1', name: 'Boss', roles: ['Super Admin'], type: 'admin' }, directorMode: mode,
  })

  it('is refused without money rights and outside All whitelabels mode', async () => {
    await assert.rejects(Query.dashboardWhitelabels(undefined, range, support()), /dashboard money needs finance or reporting access/)
    await assert.rejects(Query.dashboardWhitelabels(undefined, range, finance()), /All whitelabels mode/)
    await assert.rejects(Query.dashboardWhitelabels(undefined, range, superAdmin('whitelabel')), /All whitelabels mode/)
  })

  it('lists demo-club for the Super Admin in core mode', async () => {
    const answer = await Query.dashboardWhitelabels(undefined, range, superAdmin('core'))
    const row = answer.rows.find((r: { id: string }) => r.id === TENANT)
    assert.ok(row, 'demo-club is listed')
    assert.equal(typeof row.ngr, 'number')
    assert.ok(row.turnover > 0)
    assert.ok(row.activePlayers > 0)
    assert.deepEqual(answer.leftOut, [])
  })
})

describe('a dashboard role with finance:read', () => {
  it('gets the money of dashboardOperations and realtimeSnapshot', async () => {
    const ops = await Query.dashboardOperations(undefined, range, finance())
    assert.equal(ops.money, true)
    assert.equal(typeof ops.pendingWithdrawalAmount, 'number')
    const snap = await Query.realtimeSnapshot(undefined, {}, finance())
    assert.equal(snap.money, true)
    assert.equal(typeof snap.depositsLastHour, 'number')
  })

  it('is not refused by dashboardTrendSeries', async () => {
    const series = await Query.dashboardTrendSeries(undefined, range, finance())
    assert.ok(Array.isArray(series.days))
  })
})
