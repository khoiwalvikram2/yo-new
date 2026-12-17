/**
 * The roles a new whitelabel starts with (createWhitelabel runs seedDefaultRBAC for its id).
 *
 * 2026-12-17, live on asiasport: its Whitelabel Admin pressed Grant all in the role editor and the server answered
 * "Cannot grant permission support.chat:assign: you do not hold it". Migration 0012 gave every Whitelabel Admin role
 * that existed then the support chat and shared/scripts/seedRbac.ts marks the role and grants it the chat, but the
 * template admin-backend uses for a whitelabel created later did neither. That whitelabel's administrator held no
 * support.chat and, without `is_whitelabel_admin`, was not the owner the support inbox looks for.
 *
 * Seeds a throwaway `vfyfix-` tenant and removes it. Requires DATABASE_URL.
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'

const T = `vfyfix-wltpl-${randomUUID().slice(0, 8)}`

let db: (typeof import('@src/db/client.js'))['db']

before(async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL must be set')
  ;({ db } = await import('@src/db/client.js'))
  const { seedDefaultRBAC } = await import('@src/repos/rbac/rbacRepo.js')
  await seedDefaultRBAC(T)
})

after(async () => {
  if (db) {
    await db.execute(sql`DELETE FROM role_permissions WHERE tenant = ${T}`)
    await db.execute(sql`DELETE FROM permissions WHERE tenant = ${T}`)
    await db.execute(sql`DELETE FROM roles WHERE tenant = ${T}`)
  }
})

const rolePairs = async (name: string) =>
  (await db.execute(sql`SELECT p.domain || ':' || p.action AS pair FROM roles r
    JOIN role_permissions rp ON rp.role_id = r.id AND rp.tenant = r.tenant
    JOIN permissions p ON p.id = rp.permission_id AND p.tenant = rp.tenant
    WHERE r.tenant = ${T} AND r.name = ${name} ORDER BY 1`)).rows.map((row: any) => String(row.pair))

describe("a new whitelabel's administrator role", () => {
  it('holds the support chat, as migration 0012 gave every existing one', async () => {
    const chat = (await rolePairs('Whitelabel Admin')).filter((pair) => pair.startsWith('support.chat:'))
    assert.deepEqual(chat, ['support.chat:assign', 'support.chat:reply', 'support.chat:settings', 'support.chat:view'])
  })

  it('is marked as the administrator, so a rename keeps the inbox and the CRM', async () => {
    const rows = (await db.execute(sql`SELECT name, is_whitelabel_admin AS flag FROM roles WHERE tenant = ${T} ORDER BY name`)).rows as Array<{ name: string; flag: boolean }>
    assert.deepEqual(rows.filter((row) => row.flag).map((row) => row.name), ['Whitelabel Admin'], 'only the administrator role is marked')
  })

  it('still holds the flat grants it had (nothing else is taken away)', async () => {
    const pairs = await rolePairs('Whitelabel Admin')
    for (const pair of ['roles:read', 'roles:write', 'roles:delete', 'roles:assign', 'users:read', 'agents:manage']) {
      assert.ok(pairs.includes(pair), `${pair} is missing`)
    }
  })
})
