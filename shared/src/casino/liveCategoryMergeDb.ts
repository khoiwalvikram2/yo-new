/**
 * Applies planLiveCategoryMerge to one tenant's categories (owner 2026-12-28): live twins fold into the casino
 * category of their game type, the other live categories lose "Live", and an empty second lounge on the Live Casino
 * tab goes. The caller owns the transaction (scripts/mergeLiveCasinoCategories.ts runs a dry run, then --apply).
 */
import type { Pool, PoolClient } from 'pg'
import {
  planLiveCategoryMerge, type LiveCategoryMergeApplied, type LiveCategoryMergePlan, type LiveMergeMainCategory, type MergeCategoryRow,
} from './liveCategoryMerge.js'

export type { LiveCategoryMergeApplied }

type Queryable = Pick<Pool | PoolClient, 'query'>

/** Every category of the tenant (all tabs) with its game ids in their order. `lock` holds the rows until the transaction ends. */
export async function readTenantCategoryRows(client: Queryable, tenantId: string, opts: { lock?: boolean } = {}): Promise<MergeCategoryRow[]> {
  if (opts.lock) await client.query('SELECT id FROM casino_categories WHERE tenant_id = $1 FOR UPDATE', [tenantId])
  const { rows } = await client.query(`
    SELECT c.id, c.main_category, c.type, c.slug, c.name, c."order", c.is_active,
      COALESCE(array_agg(g.game_id ORDER BY g."order", g.id) FILTER (WHERE g.game_id IS NOT NULL), '{}') AS game_ids
    FROM casino_categories AS c
    LEFT JOIN casino_category_games AS g ON g.category_id = c.id
    WHERE c.tenant_id = $1
    GROUP BY c.id
    ORDER BY c.main_category, c."order" NULLS LAST, c.id`, [tenantId])
  return rows.map((r) => ({
    id: Number(r.id),
    mainCategory: r.main_category as LiveMergeMainCategory,
    type: String(r.type),
    slug: String(r.slug),
    name: String(r.name),
    order: r.order == null ? null : Number(r.order),
    gameIds: (r.game_ids as Array<number | string>).map(Number),
    isActive: Boolean(r.is_active),
  }))
}

function expectOne(rowCount: number | null, what: string) {
  if (rowCount !== 1) throw new Error(`${what}: expected 1 row, changed ${rowCount ?? 0}`)
}

/** Writes the plan. Throws (so the caller rolls back) when the data moved under it. */
export async function applyLiveCategoryMerge(client: Queryable, tenantId: string, plan: LiveCategoryMergePlan): Promise<LiveCategoryMergeApplied> {
  const applied: LiveCategoryMergeApplied = { gamesMoved: 0, categoriesDeleted: 0, renamed: 0, loungesRemoved: 0 }
  for (const { from, into, moveGameIds } of plan.merges) {
    // Live tables follow after the casino category's last game, in their old order; a game already there stays where it is.
    const moved = await client.query(`
      INSERT INTO casino_category_games (category_id, game_id, image_data, "order")
      SELECT $2, l.game_id, l.image_data,
        (SELECT COALESCE(MAX(x."order"), -1) FROM casino_category_games AS x WHERE x.category_id = $2)
          + ROW_NUMBER() OVER (ORDER BY l."order", l.id)
      FROM casino_category_games AS l
      WHERE l.category_id = $1
        AND NOT EXISTS (SELECT 1 FROM casino_category_games AS x WHERE x.category_id = $2 AND x.game_id = l.game_id)
      ON CONFLICT (category_id, game_id) DO NOTHING`, [from.id, into.id])
    if ((moved.rowCount ?? 0) !== moveGameIds.length) {
      throw new Error(`${from.name} into ${into.name}: planned ${moveGameIds.length} games, moved ${moved.rowCount ?? 0}`)
    }
    applied.gamesMoved += moved.rowCount ?? 0
    await client.query('UPDATE casino_categories SET updated_at = now() WHERE id = $1 AND tenant_id = $2', [into.id, tenantId])
    const deleted = await client.query('DELETE FROM casino_categories WHERE id = $1 AND tenant_id = $2', [from.id, tenantId])
    expectOne(deleted.rowCount, `delete ${from.name}`)
    applied.categoriesDeleted++
  }
  for (const { category, name } of plan.renames) {
    const renamed = await client.query('UPDATE casino_categories SET name = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2', [category.id, tenantId, name])
    expectOne(renamed.rowCount, `rename ${category.name}`)
    applied.renamed++
  }
  for (const lounge of plan.removeEmptyLounges) {
    const removed = await client.query(`
      DELETE FROM casino_categories AS c
      WHERE c.id = $1 AND c.tenant_id = $2 AND c.type = 'lounge'
        AND NOT EXISTS (SELECT 1 FROM casino_category_games AS g WHERE g.category_id = c.id)`, [lounge.id, tenantId])
    expectOne(removed.rowCount, `remove empty lounge #${lounge.id}`)
    applied.loungesRemoved++
  }
  return applied
}

/** Lock, read, plan and apply for one tenant inside the caller's transaction. */
export async function mergeLiveCasinoCategoriesForTenant(client: Queryable, tenantId: string) {
  const tenant = await client.query('SELECT id FROM whitelabels WHERE id = $1', [tenantId])
  if (tenant.rowCount !== 1) throw new Error(`no whitelabel with id ${tenantId}`)
  const before = await readTenantCategoryRows(client, tenantId, { lock: true })
  const plan = planLiveCategoryMerge(before)
  const applied = await applyLiveCategoryMerge(client, tenantId, plan)
  const after = await readTenantCategoryRows(client, tenantId)
  return { before, plan, applied, after }
}
