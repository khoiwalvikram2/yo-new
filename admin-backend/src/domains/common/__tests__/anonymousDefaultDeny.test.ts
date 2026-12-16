/**
 * A caller with no session reaches the pre-session fields and nothing else, on the real schema and resolver map
 * (domains/crmSurfaceGuard.ts).
 *
 * Measured before (security port of the sibling fork's 2026-12-08 incident, 2026-12-13): guardAdminSurface refused
 * CRM principals and refused tokens but let a caller with no token through to every resolver, each of which had to
 * refuse it on its own. Here the operations are executed through mercurius, so the guard sees the resolve info a
 * real request carries, aliases and all.
 *
 * No database required: every refusal here happens before a resolver runs, and the context for a request without a
 * token is built without one.
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import Fastify, { type FastifyInstance } from 'fastify'
import mercurius from 'mercurius'
import { AUTHENTICATION_REQUIRED_MESSAGE, CRM_SIGN_IN_REQUIRED_MESSAGE } from '../../crmSurfaceGuard.js'

type GqlResult = { data?: Record<string, any> | null; errors?: Array<{ message: string }> }

let app: FastifyInstance
let domainResolvers: Record<string, any>

before(async () => {
  const { typeDefs, resolvers } = await import('@src/schema.js')
  const { buildAuthContext } = await import('@src/domains/common/auth.js')
  domainResolvers = resolvers as Record<string, any>
  app = Fastify()
  await app.register(mercurius as any, {
    schema: typeDefs,
    resolvers,
    graphiql: false,
    // The part of buildGraphqlContext (src/index.ts) a request without a token exercises.
    context: async (request: any) => ({
      request,
      ...(await buildAuthContext(request, 'default')),
      tenant: 'default',
      whitelabel: { id: 'default' },
    }),
  })
})

after(async () => {
  await app?.close()
})

async function gql(query: string): Promise<GqlResult> {
  const res = await app.inject({ method: 'POST', url: '/graphql', headers: { 'content-type': 'application/json' }, payload: { query } })
  return res.json() as GqlResult
}
const messages = (r: GqlResult) => (r.errors ?? []).map((e) => e.message)

describe('through mercurius, as a caller with no token', () => {
  it('cannot read the whitelabel list', async () => {
    const r = await gql('{ whitelabels { id } }')
    assert.deepEqual(messages(r), [AUTHENTICATION_REQUIRED_MESSAGE])
    assert.equal(r.data ?? null, null)
  })

  it('cannot reach the adjustWallet resolver, under an alias too', async () => {
    // A non-numeric id makes the resolver answer "Invalid userId" (or similar) if it is ever reached.
    const r = await gql('mutation { w: adjustWallet(userId: "not-a-number", amount: 1) { __typename } }')
    assert.deepEqual(messages(r), [AUTHENTICATION_REQUIRED_MESSAGE])
  })

  it('cannot open the agent reads namespace, but reaches the one where agentLogin lives', async () => {
    assert.deepEqual(messages(await gql('{ agents { __typename } }')), [AUTHENTICATION_REQUIRED_MESSAGE])
    const r = await gql('mutation { agents { __typename } }')
    assert.deepEqual(messages(r), [])
    assert.equal(r.data?.agents?.__typename, 'AgentsMutation')
  })

  it('still gets liveness', async () => {
    const r = await gql('{ health }')
    assert.deepEqual(messages(r), [])
    assert.equal(r.data?.health, 'ok')
  })

  it('reaches crmMe (null) but no other crm field', async () => {
    const me = await gql('{ crmMe { id } }')
    assert.deepEqual(messages(me), [])
    assert.equal(me.data?.crmMe, null)
    assert.deepEqual(messages(await gql('{ crmUsers { id } }')), [CRM_SIGN_IN_REQUIRED_MESSAGE])
    assert.deepEqual(messages(await gql('mutation { crmArchiveTag(id: "1", archived: true) { ok } }')), [CRM_SIGN_IN_REQUIRED_MESSAGE])
  })

  it('cannot smuggle a refused field in beside an allowed one', async () => {
    const r = await gql('{ health whitelabels { id } }')
    assert.deepEqual(messages(r), [AUTHENTICATION_REQUIRED_MESSAGE])
  })
})

describe('on the real resolver map, every root field but the pre-session ones refuses a caller with no session', () => {
  const ADMIN_PRE_SESSION = ['Query.health', 'Query.whitelabelCurrent', 'Query.whitelabel', 'Mutation.login', 'Mutation.logout', 'Mutation.agents']
  const CRM_PRE_SESSION = ['Mutation.crmLogin', 'Query.crmMe']

  it('refuses before the resolver runs, admin and crm fields alike', () => {
    const reached: string[] = []
    let checked = 0
    for (const root of ['Query', 'Mutation'] as const) {
      for (const [name, fn] of Object.entries(domainResolvers[root] as Record<string, unknown>)) {
        if (typeof fn !== 'function') continue
        const field = `${root}.${name}`
        if (ADMIN_PRE_SESSION.includes(field) || CRM_PRE_SESSION.includes(field)) continue
        checked++
        try {
          // Throws synchronously from the guard; a resolver that ran would return (or reject) instead.
          const out = fn(undefined, {}, {}, { parentType: { name: root }, fieldName: name })
          if (out && typeof (out as Promise<unknown>).catch === 'function') (out as Promise<unknown>).catch(() => {})
          reached.push(field)
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          if (msg !== AUTHENTICATION_REQUIRED_MESSAGE && msg !== CRM_SIGN_IN_REQUIRED_MESSAGE) reached.push(`${field} (${msg.slice(0, 60)})`)
        }
      }
    }
    assert.ok(checked > 400, `expected the whole surface, checked ${checked}`)
    assert.deepEqual(reached, [], 'a field reached its resolver without a session')
  })

  it('leaves every agents.* mutation but agentLogin refusing a caller with no session (guardAgentMutations)', () => {
    const open: string[] = []
    for (const [name, fn] of Object.entries(domainResolvers.AgentsMutation as Record<string, unknown>)) {
      if (typeof fn !== 'function' || name === 'agentLogin') continue
      try {
        const out = (fn as (...a: unknown[]) => unknown)(undefined, {}, {}, { parentType: { name: 'AgentsMutation' }, fieldName: name })
        if (out && typeof (out as Promise<unknown>).catch === 'function') (out as Promise<unknown>).catch(() => {})
        open.push(name)
      } catch (e) {
        if (!/^Unauthorized: authentication required$/.test(e instanceof Error ? e.message : String(e))) open.push(`${name} (${String(e).slice(0, 60)})`)
      }
    }
    assert.deepEqual(open, [])
  })
})
