/**
 * The agent's "Carry Forward Loss" switch (owner 2026-12-14), end to end through the real createAgent / updateAgent
 * resolvers and agents.carry_forward_loss:
 *
 * - a new agent starts off; an administrator may switch it on for a COMMISSION agent; SHARING and CREDIT never carry;
 * - an agent creating or editing a sub-agent may not switch it (carrying lowers what the parent pays the sub-agent),
 *   though the edit form's echo of the stored value is not a change;
 * - an administrator may change it on Edit, and the change is audited.
 *
 * Requires DATABASE_URL (run it on the QA copy). Its rows live in a throwaway whitelabel and are deleted afterwards,
 * except the audit rows, which are never deleted.
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'

const RUN = Math.random().toString(36).slice(2, 8)
const TENANT = `vfyfix-agcarry-${RUN}`
const ADMIN_ID = '990002'

let db: (typeof import('@src/db/client.js'))['db']
let m: any

const admin = () => ({
  user: { sub: ADMIN_ID, type: 'admin', roles: ['Whitelabel Admin'] },
  tenant: TENANT,
  whitelabel: { id: TENANT },
})
const asAgent = (agentId: string) => ({
  user: { sub: agentId, type: 'agent', agentId, isReadOnly: false, roles: [] },
  tenant: TENANT,
  whitelabel: { id: TENANT },
})
const commission = (username: string, over: Record<string, unknown> = {}) => ({
  schemeType: 'COMMISSION',
  allowedDomains: ['sports'],
  username,
  password: 'secret123',
  currency: 'INR',
  ...over,
})
const carryOf = async (agentId: string) =>
  ((await db.execute(sql`SELECT carry_forward_loss FROM agents WHERE id = ${agentId}`)).rows[0] as { carry_forward_loss: boolean }).carry_forward_loss
const agentNamed = async (username: string) =>
  (await db.execute(sql`SELECT agent_id FROM agent_credentials WHERE tenant_id = ${TENANT} AND username = ${username}`)).rows.length

let parentOff = ''
let parentOn = ''

before(async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL must be set')
  ;({ db } = await import('@src/db/client.js'))
  m = (await import('@src/domains/agents/resolvers/mutations.js')).buildAgentsMutationResolvers()
  await db.execute(sql`
    INSERT INTO whitelabels (id, name, domain, status)
    VALUES (${TENANT}, 'vfyfix agent carry', ${TENANT + '.test'}, 'active')
    ON CONFLICT (id) DO NOTHING`)
  parentOff = String((await m.createAgent(null, { input: commission(`vfycarryoff${RUN}`) }, admin())).id)
  parentOn = String((await m.createAgent(null, { input: commission(`vfycarryon${RUN}`, { carryForwardLoss: true }) }, admin())).id)
})

after(async () => {
  if (db) {
    await db.execute(sql`
      DELETE FROM agent_hierarchy_closure
      WHERE ancestor_id IN (SELECT id FROM agents WHERE tenant_id = ${TENANT})
         OR descendant_id IN (SELECT id FROM agents WHERE tenant_id = ${TENANT})`)
    await db.execute(sql`DELETE FROM agent_credentials WHERE tenant_id = ${TENANT}`)
    await db.execute(sql`DELETE FROM agents WHERE tenant_id = ${TENANT} AND parent_agent_id IS NOT NULL`)
    await db.execute(sql`DELETE FROM agents WHERE tenant_id = ${TENANT}`)
    await db.execute(sql`DELETE FROM whitelabels WHERE id = ${TENANT}`)
  }
  const { closeRedisEmitter } = await import('@src/realtime/redisPubsub.js')
  await closeRedisEmitter().catch(() => {})
})

describe('an administrator creating an agent', () => {
  it('a COMMISSION agent starts off when the switch is not sent', async () => {
    assert.equal(await carryOf(parentOff), false)
  })

  it('switched on, it is stored on and audited with the creation', async () => {
    assert.equal(await carryOf(parentOn), true)
    const row = (await db.execute(sql`
      SELECT after FROM audit_logs
      WHERE tenant = ${TENANT} AND action = 'create_agent' AND resource_id = ${parentOn}`)).rows[0] as { after: any }
    assert.equal(row?.after?.carryForwardLoss, true)
  })

  it('SHARING never carries, even when asked', async () => {
    const id = String((await m.createAgent(null, {
      input: { ...commission(`vfycarrysh${RUN}`, { carryForwardLoss: true }), schemeType: 'SHARING' },
    }, admin())).id)
    assert.equal(await carryOf(id), false)
  })
})

describe('an agent creating a sub-agent', () => {
  it('may not switch it on: refused, and no agent is left behind', async () => {
    const username = `vfycarryref${RUN}`
    await assert.rejects(
      m.createAgent(null, { input: commission(username, { carryForwardLoss: true }) }, asAgent(parentOn)),
      /Forbidden: an agent cannot switch on Carry Forward Loss/
    )
    assert.equal(await agentNamed(username), 0)
  })

  it('without the switch, the sub-agent is created off', async () => {
    const id = String((await m.createAgent(null, { input: commission(`vfycarrysub${RUN}`) }, asAgent(parentOn))).id)
    assert.equal(await carryOf(id), false)
  })
})

describe('editing the switch', () => {
  let sub = ''
  before(async () => {
    sub = String((await m.createAgent(null, {
      input: commission(`vfycarryed${RUN}`, { parentAgentId: parentOff, carryForwardLoss: true }),
    }, admin())).id)
  })

  it('an agent may not change its sub-agent\'s switch, but the echoed value is no change', async () => {
    await assert.rejects(
      m.updateAgent(null, { input: { id: sub, carryForwardLoss: false } }, asAgent(parentOff)),
      /an agent cannot change carryForwardLoss/
    )
    assert.equal(await carryOf(sub), true)
    await m.updateAgent(null, { input: { id: sub, carryForwardLoss: true } }, asAgent(parentOff))
    assert.equal(await carryOf(sub), true)
  })

  it('an administrator switches it off and on again, and each change is audited', async () => {
    const off = await m.updateAgent(null, { input: { id: sub, carryForwardLoss: false } }, admin())
    assert.equal(off.carryForwardLoss, false)
    assert.equal(await carryOf(sub), false)
    await m.updateAgent(null, { input: { id: sub, carryForwardLoss: true } }, admin())
    assert.equal(await carryOf(sub), true)
    const rows = (await db.execute(sql`
      SELECT before, after FROM audit_logs
      WHERE tenant = ${TENANT} AND action = 'update_agent' AND resource_id = ${sub} AND actor_id = ${ADMIN_ID}
      ORDER BY created_at`)).rows as Array<{ before: any; after: any }>
    assert.deepEqual(rows.map((r) => [r.before?.carryForwardLoss, r.after?.carryForwardLoss]), [[true, false], [false, true]])
  })

  it('an update that does not send the switch leaves it as it is', async () => {
    await m.updateAgent(null, { input: { id: sub, status: 'ACTIVE' } }, admin())
    assert.equal(await carryOf(sub), true)
  })
})
