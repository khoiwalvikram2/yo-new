/**
 * Chip figures for the Executive Dashboard, since the CREDIT scheme moved to Deposit/Withdraw chips
 * (docs/superpowers/specs/2026-11-02-credit-dw-chips-design.md §2 and §6). Every figure comes from ChipService's
 * batch reads, so the dashboard shows exactly what the Chips pages show. Network totals take the top of each chip
 * chain only (memory gw-agent-hierarchy-model): an agent's downline balance already counts every chip below it.
 *
 * There is no credit reference and no Ref P/L (owner 2026-12-13, migration 0028): the "low on chips" ranking, the
 * credit shape and the Ref P/L sums that lived here are gone. CREDIT P/L is settled in the Settlement Center.
 *
 * The retired CREDIT columns (credit_used, credit_available, settlement_balance) are never read here.
 * ChipService reads one whitelabel at a time, so in director core mode (tenant undefined) the accounts are
 * grouped by tenant first.
 */
import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/db/client.js'
import { chipService, type ChipAccount } from '@/domains/agents/services/ChipService.js'

export interface ChipDashboardScope {
  /** undefined: director core mode, every whitelabel. */
  tenant?: string
}

/** A CREDIT account of one whitelabel. */
export interface ChipAccountRef {
  tenant: string
  id: string
}

const inScope = (column: SQL, tenant?: string): SQL => (tenant === undefined ? sql`TRUE` : sql`${column} = ${tenant}`)

async function accountRefs(query: SQL): Promise<ChipAccountRef[]> {
  const result = await db.execute(query)
  return (result.rows as Array<Record<string, unknown>>).map((r) => ({ tenant: String(r.tenant), id: String(r.id) }))
}

function groupByTenant(refs: readonly ChipAccountRef[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const ref of refs) {
    const ids = out.get(ref.tenant)
    if (ids) ids.push(ref.id)
    else out.set(ref.tenant, [ref.id])
  }
  return out
}

const key = (tenant: string, id: string) => `${tenant}\u0000${id}`

/** The agents' ChipAccounts, in the order given. Anything that is not a CREDIT agent of its tenant is left out. */
export async function agentChipAccounts(refs: readonly ChipAccountRef[]): Promise<ChipAccount[]> {
  const found = new Map<string, ChipAccount>()
  for (const [tenant, ids] of groupByTenant(refs)) {
    // Keyed by lower-case agent id (ChipService.chipAccountsForAgents).
    for (const [id, account] of await chipService.chipAccountsForAgents(tenant, ids)) found.set(key(tenant, id), account)
  }
  return refs.flatMap((ref) => found.get(key(ref.tenant, ref.id.toLowerCase())) ?? [])
}

/** The players' ChipAccounts, in the order given. Anything that is not a credit player of its tenant is left out. */
export async function playerChipAccounts(refs: readonly ChipAccountRef[]): Promise<ChipAccount[]> {
  const found = new Map<string, ChipAccount>()
  for (const [tenant, ids] of groupByTenant(refs)) {
    // Keyed by the player id as a string (ChipService.chipAccountsForPlayers).
    for (const [id, account] of await chipService.chipAccountsForPlayers(tenant, ids)) found.set(key(tenant, id), account)
  }
  return refs.flatMap((ref) => found.get(key(ref.tenant, ref.id)) ?? [])
}

/**
 * The top of each chip chain: CREDIT agents with no CREDIT agent above them in agent_hierarchy_closure. These
 * are the root CREDIT agents, plus any CREDIT agent whose only uplines are of another scheme, so no chip below
 * them is counted twice and none is dropped.
 */
export async function topCreditAgents(scope: ChipDashboardScope): Promise<ChipAccount[]> {
  return agentChipAccounts(await accountRefs(sql`
    SELECT a.tenant_id AS tenant, a.id::text AS id
    FROM agents a
    WHERE ${inScope(sql`a.tenant_id`, scope.tenant)} AND a.scheme_type::text = 'CREDIT'
      AND NOT EXISTS (
        SELECT 1 FROM agent_hierarchy_closure h JOIN agents up ON up.id = h.ancestor_id
        WHERE h.descendant_id = a.id AND h.ancestor_id <> a.id AND h.depth > 0 AND up.scheme_type::text = 'CREDIT')
    ORDER BY a.tenant_id, a.id`))
}

/** The whitelabel's own credit players (WHITELABEL_CREDIT): its direct chip downline beside its root agents. */
export async function whitelabelCreditPlayers(scope: ChipDashboardScope): Promise<ChipAccount[]> {
  return playerChipAccounts(await accountRefs(sql`
    SELECT u.tenant, u.id::text AS id
    FROM users u
    WHERE ${inScope(sql`u.tenant`, scope.tenant)} AND u.player_type::text = 'WHITELABEL_CREDIT'
    ORDER BY u.tenant, u.id`))
}
