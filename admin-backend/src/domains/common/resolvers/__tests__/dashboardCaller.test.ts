/**
 * Who may read the dashboard's analytics (dashboardTrends, dashboardTrendSeries and the insight cards), and for which
 * tenant: one helper, dashboardCaller. overview.dashboard:view is required, an agent is refused (its figures come
 * from overviewKPIs, scoped to its own players), and only a Super Admin in core mode reads every whitelabel.
 * No database: the refusals come before any read.
 *   node --test --import tsx src/domains/common/resolvers/__tests__/dashboardCaller.test.ts
 */
import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { dashboardCaller } from '../../dashboardCaller.js'
import { commonQueryResolvers } from '../queries.js'

after(async () => {
  // Importing the resolvers loads the db client; close what it may have opened.
  const { pool } = await import('@src/db/client.js')
  await pool.end().catch(() => {})
})

const VIEW = [{ domain: 'overview.dashboard', actions: ['view'] }]
const superAdmin = (directorMode: 'core' | 'whitelabel', directorWhitelabelId?: string) =>
  ({ user: { roles: ['Super Admin'] }, permissions: [{ domain: 'all', actions: ['*'] }], directorMode, directorWhitelabelId, tenant: 'default', whitelabel: { id: 'default' } })
const admin = { user: { roles: ['Whitelabel Admin'] }, permissions: VIEW, directorMode: 'core', tenant: 'brand', whitelabel: { id: 'brand' } }
const agent = { user: { type: 'agent', agentId: 7, roles: [] }, permissions: VIEW, tenant: 'brand', whitelabel: { id: 'brand' } }
const noView = { user: { roles: ['Support'] }, permissions: [{ domain: 'players.list', actions: ['view'] }], tenant: 'brand', whitelabel: { id: 'brand' } }

describe('dashboardCaller', () => {
  it('a Super Admin in core mode reads every whitelabel; in whitelabel mode the one picked', () => {
    assert.deepEqual(dashboardCaller(superAdmin('core')), { tenant: undefined, whitelabelId: undefined })
    assert.deepEqual(dashboardCaller(superAdmin('whitelabel', 'brand-b')), { tenant: 'brand-b', whitelabelId: 'brand-b' })
  })

  it('anyone else reads its own whitelabel, whatever mode it asks for', () => {
    assert.deepEqual(dashboardCaller(admin), { tenant: 'brand', whitelabelId: 'brand' })
  })

  it('refuses an agent and a caller without overview.dashboard:view', () => {
    assert.throws(() => dashboardCaller(agent), /not available to agents/)
    assert.throws(() => dashboardCaller(noView), /insufficient permissions to view dashboard/)
  })
})

describe('the resolvers that use it refuse before reading anything', () => {
  const resolvers = commonQueryResolvers as unknown as Record<string, (parent: unknown, args: unknown, ctx: unknown) => Promise<unknown>>
  for (const field of ['dashboardTrends', 'dashboardTrendSeries', 'dashboardInsights']) {
    it(`${field} refuses an agent and a caller without the permission`, async () => {
      await assert.rejects(async () => resolvers[field](undefined, {}, agent), /not available to agents/)
      await assert.rejects(async () => resolvers[field](undefined, {}, noView), /insufficient permissions to view dashboard/)
    })
  }
})

describe("the assistant's trends tool", () => {
  it('reads dashboardTrendSeries, so its answer names the whitelabels "All whitelabels" mode left out', async () => {
    const { listTools } = await import('@src/domains/aiAssistant/tools/registry.js')
    const { ALLOWED_QUERIES } = await import('@src/domains/aiAssistant/tools/resolverBridge.js')
    const { domainResolvers } = await import('@src/domains/index.js')
    const tool = listTools().find((t) => t.name === 'get_dashboard_trends')
    assert.equal(tool?.kind, 'read')
    assert.match(tool!.description, /leftOut/)
    assert.equal(ALLOWED_QUERIES.has('dashboardTrendSeries'), true)
    assert.equal(ALLOWED_QUERIES.has('dashboardTrends'), false)
    const query = domainResolvers.Query as Record<string, unknown>
    const real = query.dashboardTrendSeries
    query.dashboardTrendSeries = async () => ({ days: [], leftOut: ['Bravo Bet'] })
    try {
      const answer = await (tool as { handler: (args: unknown, ctx: unknown) => Promise<unknown> }).handler({}, superAdmin('core'))
      assert.deepEqual(answer, { data: { days: [], leftOut: ['Bravo Bet'] } })
    } finally {
      query.dashboardTrendSeries = real
    }
  })
})
