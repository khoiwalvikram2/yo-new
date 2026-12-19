/**
 * The Players list's P/L badge follows the P/L it sits beside — against the real database, READ ONLY
 * (every statement is a SELECT; with no suitable data the check skips).
 *
 *   - PLAYERS-PL-TREND (2026-12-19): the badge compared "GGR − net deposits" (the house's side, with the
 *     deposits in) of the last 30 days with the 30 before, beside the player's own P/L. A credit player who
 *     lost ₹2,000 showed "P/L −₹2,000 · Up"; a player who deposited showed Down whatever he won. The badge now
 *     compares the player's settled P/L (the figure shown) of the last 30 days with the 30 days before.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/users/services/__tests__/playerPlTrend.integration.test.ts
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'

const hasDb = Boolean(process.env.DATABASE_URL)

let db: any
/** Tenant → players whose every bet (sports, casino, matka) is from the last 30 days, with a settled one. */
const recent = new Map<string, Array<{ id: number; type: string }>>()

async function q(query: ReturnType<typeof sql>): Promise<any[]> {
  const r = await db.execute(query)
  return r?.rows ?? []
}

describe('Players list: the P/L badge follows the P/L shown', { skip: !hasDb }, () => {
  before(async () => {
    ;({ db } = await import('@src/db/client.js'))
    const rows = await q(sql`
      WITH bets AS (
        SELECT user_id, created_at, status::text IN ('won', 'lost', 'settled') AS settled FROM sports_bets
        UNION ALL SELECT user_id, created_at, status::text IN ('won', 'lost') FROM casino_bets
        UNION ALL SELECT user_id, created_at, status::text IN ('won', 'lost') FROM matka_bets
      )
      SELECT u.id, u.tenant, COALESCE(u.player_type, 'REGULAR') AS type
      FROM users u JOIN bets b ON b.user_id = u.id
      GROUP BY u.id, u.tenant, u.player_type
      HAVING MIN(b.created_at) > now() - interval '29 days' AND bool_or(b.settled)
      LIMIT 50`)
    for (const row of rows) {
      const list = recent.get(row.tenant) ?? []
      list.push({ id: Number(row.id), type: String(row.type) })
      recent.set(row.tenant, list)
    }
  })

  after(async () => {
    const { closeRedisEmitter } = await import('@src/realtime/redisPubsub.js')
    await closeRedisEmitter().catch(() => {})
  })

  it('a player with bets from the last 30 days only: Up when his P/L is above 0, Down below, Neutral at 0', async (t) => {
    if (recent.size === 0) return t.skip('no player with only recent settled bets in this database')
    const { PlayerListStatsService } = await import('../PlayerListStatsService.js')
    const service = new PlayerListStatsService()
    let checked = 0
    for (const [tenant, players] of recent) {
      const stats = await service.getStatsForPlayers(players.map((p) => p.id), tenant, new Map(players.map((p) => [p.id, p.type])))
      for (const player of players) {
        const s = stats.get(player.id)
        assert.ok(s, `stats for player ${player.id}`)
        const pl = Number(s.profitLoss ?? 0)
        const expected = pl > 0 ? 'up' : pl < 0 ? 'down' : 'neutral'
        assert.equal(s.plTrend, expected, `player ${player.id} (${tenant}): P/L ${pl}`)
        checked++
      }
    }
    assert.ok(checked > 0)
  })
})
