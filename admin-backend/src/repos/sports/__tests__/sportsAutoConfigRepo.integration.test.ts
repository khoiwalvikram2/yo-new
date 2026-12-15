/**
 * providerLeagueCodes turns a DB league id that an older Auto config saved into the provider league code the feed
 * knows (the feed answers [] for a DB id, so such a run added nothing). Requires DATABASE_URL: makes its own sport and
 * league (by their own code) and deletes both afterwards.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/sports/__tests__/sportsAutoConfigRepo.integration.test.ts
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'

const CODE = `vfyog-autoingest-${Date.now()}`

let db: (typeof import('@src/db/client.js'))['db']
let pgPool: (typeof import('@src/db/client.js'))['pool']
let providerLeagueCodes: (typeof import('@src/repos/sports/sportsAutoConfigRepo.js'))['providerLeagueCodes']
let sportId = ''
let leagueId = ''

async function rows(query: ReturnType<typeof sql>): Promise<any[]> {
  const result: any = await db.execute(query)
  return Array.isArray(result) ? result : result?.rows ?? []
}

describe('providerLeagueCodes', () => {
  before(async () => {
    ;({ db, pool: pgPool } = await import('@src/db/client.js'))
    ;({ providerLeagueCodes } = await import('@src/repos/sports/sportsAutoConfigRepo.js'))
    const { upsertLeague } = await import('@src/repos/sports/sportsRepo.js')
    ;[{ id: sportId }] = await rows(sql`INSERT INTO sports (sport_code, key, name, status) VALUES (${CODE}, ${CODE}, ${CODE}, 'active') RETURNING id`)
    leagueId = String(await upsertLeague({ sportId: String(sportId), leagueCode: CODE, key: CODE, name: 'Auto ingest test league' }))
  })

  after(async () => {
    try {
      if (leagueId) await db.execute(sql`DELETE FROM sports_leagues WHERE id = ${leagueId} AND league_code = ${CODE}`)
      if (sportId) await db.execute(sql`DELETE FROM sports WHERE id = ${sportId} AND sport_code = ${CODE}`)
    } finally {
      await pgPool.end()
    }
  })

  it('reads a saved DB league id as its provider code, in any letter case', async () => {
    assert.deepEqual(await providerLeagueCodes([leagueId, leagueId.toUpperCase(), 'plain-code', ' ', leagueId]), [CODE, 'plain-code'])
  })

  it('keeps provider codes and unknown ids as they are, and treats nothing as nothing', async () => {
    const unknown = randomUUID()
    assert.deepEqual(await providerLeagueCodes(['101480', unknown]), ['101480', unknown])
    assert.deepEqual(await providerLeagueCodes(null), [])
    assert.deepEqual(await providerLeagueCodes([]), [])
  })
})
