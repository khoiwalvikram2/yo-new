/**
 * A whitelabel's module switches (app_configs sportsEnabled … registerEnabled) as they bind its own admins,
 * sub-admins and agents in the admin. Owner, 2026-12-10: a module that is off is refused by the API, not only
 * hidden by the panel, and that includes its old data. A Super Admin and a CRM user are never limited.
 *
 * How the refusal travels: buildGraphqlContext (src/index.ts) reads the tenant's switches here and calls
 * applyModuleSwitches, which adds a marker entry to ctx.permissions (shared/src/access/adminModules.ts). hasPermission
 * refuses every domain of an off module while the marker is there, so every gate built on it (requirePermission,
 * requireReadPermission, guardMutationMap, guardSubscriptions, allowedBetDomains …) refuses as well. Resolvers that
 * decide by identity instead of by permission read ctx.modulesOff through assertModuleOn.
 */
import {
  modulesOffFrom,
  withModulesOff,
  modulesOffIn,
  allowedDomainsOn,
  PRODUCT_MODULES,
  type AdminModule,
  type ModuleFeatureFlags,
  type PermissionEntry,
} from '@shared/access/adminModules.js'
import { hasSuperAdminRoleName } from '@src/domains/common/roleNames.js'
import { hasPermission, SESSION_ENDED_MESSAGE } from '@src/domains/common/auth.js'

/** How long a tenant's switches are trusted. updateAppConfig invalidates its own process at once; another process (SERVER_ROLE=crm) may lag by up to this. */
const TTL_MS = 30_000

type Loader = (tenant: string) => Promise<ModuleFeatureFlags | null | undefined>

const defaultLoader: Loader = async (tenant) => {
  const { getAppConfigDb } = await import('@src/repos/app-config/appConfigRepo.js')
  return getAppConfigDb(tenant)
}

let loader: Loader = defaultLoader
const cache = new Map<string, { expires: number; value: Promise<AdminModule[]> }>()

/** Tests only: read the switches through this instead of the database (null restores the database). */
export function setModulesOffLoaderForTests(fn: Loader | null): void {
  loader = fn ?? defaultLoader
  cache.clear()
}

/**
 * The modules a whitelabel has switched off, cached for a short while.
 *
 * A failed read is not cached and answers "nothing off": the switches decide what the whitelabel's staff see, and
 * a database blip should not make the whole admin refuse; the next request reads again.
 */
export async function getModulesOff(tenant: string | null | undefined): Promise<AdminModule[]> {
  const key = typeof tenant === 'string' && tenant.trim() !== '' ? tenant.trim() : 'default'
  const now = Date.now()
  const hit = cache.get(key)
  if (hit && hit.expires > now) return hit.value
  let value: Promise<AdminModule[]>
  value = Promise.resolve()
    .then(() => loader(key))
    .then(
      (flags) => modulesOffFrom(flags),
      () => {
        if (cache.get(key)?.value === value) cache.delete(key)
        return [] as AdminModule[]
      }
    )
  cache.set(key, { expires: now + TTL_MS, value })
  return value
}

/** Forget a tenant's switches (or every tenant's), so the next request reads them again. */
export function invalidateModulesOff(tenant?: string | null): void {
  if (tenant == null) cache.clear()
  else cache.delete(tenant.trim() || 'default')
}

type GateCtx = {
  user?: { type?: string; roles?: string[]; agentAllowedDomains?: string[] } & Record<string, unknown>
  permissions?: PermissionEntry[]
  crmUser?: unknown
  [key: string]: unknown
}

/** Whether the module switches do not apply to this caller: a Super Admin, a CRM user, or nobody signed in. */
export function isExemptFromModuleSwitches(ctx: GateCtx): boolean {
  if (ctx.crmUser) return true
  if (!ctx.user) return true
  if (ctx.user.type !== 'agent' && hasSuperAdminRoleName(ctx.user.roles)) return true
  return hasPermission(ctx.permissions, 'all', '*')
}

/**
 * The context with the switches applied: the permission list carries the off modules, ctx.modulesOff names them,
 * an agent's allowed products lose the ones that are off, and an agent's session ends while agents are off.
 */
export function applyModuleSwitches<T extends GateCtx>(ctx: T, off: readonly AdminModule[]): T & { modulesOff: AdminModule[] } {
  if (off.length === 0 || isExemptFromModuleSwitches(ctx)) return { ...ctx, modulesOff: [] }
  const modulesOff = [...off]
  if (ctx.user?.type === 'agent') {
    if (modulesOff.includes('agents')) {
      return {
        ...ctx,
        user: undefined,
        permissions: undefined,
        authRejected: { reason: 'session_ended', message: SESSION_ENDED_MESSAGE },
        modulesOff,
      }
    }
    return {
      ...ctx,
      user: { ...ctx.user, agentAllowedDomains: allowedDomainsOn(ctx.user.agentAllowedDomains, modulesOff) },
      permissions: withModulesOff(ctx.permissions ?? [], modulesOff),
      modulesOff,
    }
  }
  return { ...ctx, permissions: withModulesOff(ctx.permissions ?? [], modulesOff), modulesOff }
}

const MODULE_LABEL: Record<AdminModule, string> = {
  sports: 'Sports is',
  casino: 'Casino is',
  matka: 'Matka is',
  agents: 'Agents are',
  referrals: 'Referrals are',
  bonuses: 'Bonuses are',
  registration: 'Registration is',
}

/** The refusal for a module that is off, e.g. "Agents are switched off for this site." */
export function moduleOffMessage(module: AdminModule): string {
  return `${MODULE_LABEL[module]} switched off for this site.`
}

/** Whether the caller's context has this module switched off (a Super Admin's never does). */
export function isModuleOff(ctx: { modulesOff?: readonly AdminModule[] } | null | undefined, module: AdminModule): boolean {
  return Array.isArray(ctx?.modulesOff) && ctx!.modulesOff!.includes(module)
}

/** Refuses when the caller's context has this module switched off. For resolvers that decide by identity. */
export function assertModuleOn(ctx: { modulesOff?: readonly AdminModule[] } | null | undefined, module: AdminModule): void {
  if (isModuleOff(ctx, module)) throw new Error(moduleOffMessage(module))
}

/**
 * A resolver map whose every field belongs to one module: each field refuses while that module is off for the
 * caller, before it runs. For maps whose fields decide partly by identity (an agent reading its own commission),
 * where the permission marker alone would not reach every path.
 */
export function guardModuleMap<T extends Record<string, unknown>>(map: T, module: AdminModule): T {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(map)) {
    if (typeof value !== 'function') {
      out[key] = value
      continue
    }
    const fn = value as (parent: unknown, args: unknown, ctx: any, info: unknown) => unknown
    out[key] = function moduleGuarded(parent: unknown, args: unknown, ctx: any, info: unknown) {
      assertModuleOn(ctx, module)
      return fn(parent, args, ctx, info)
    }
  }
  return out as T
}

/**
 * A report's per-product rows without the products switched off for the caller (owner, 2026-12-10: an off product
 * is not reported, old data included). Totals the caller computed beforehand are left as they are.
 */
export function rowsOfProductsOn<T extends { domain?: string | null }>(
  rows: readonly T[],
  ctx: { modulesOff?: readonly AdminModule[] } | null | undefined
): T[] {
  const off = ctx?.modulesOff ?? []
  if (off.length === 0) return [...rows]
  return rows.filter((r) => !off.includes(String(r.domain ?? '').toLowerCase() as AdminModule))
}

/** The module a wallet belongs to: the bonus wallet to bonuses, the referral wallets to referrals, cash to none. */
export function moduleOfWallet(walletType: string | null | undefined): AdminModule | null {
  const wallet = String(walletType ?? '').toLowerCase().replace(/_/g, '')
  if (wallet === 'bonus') return 'bonuses'
  if (wallet === 'referralbonus' || wallet === 'referralbalance' || wallet === 'referral') return 'referrals'
  return null
}

/**
 * A list's wallet filter, or nothing when it names the wallet of a module switched off for the caller (owner,
 * 2026-12-12): the list then covers every wallet, as the panel's filter falls back to All, instead of being
 * narrowed to nothing by a wallet the panel no longer offers.
 */
export function walletFilterOn<T extends string | null | undefined>(
  walletType: T,
  ctx: { modulesOff?: readonly AdminModule[] } | null | undefined
): T | undefined {
  const module = moduleOfWallet(walletType)
  return module && isModuleOff(ctx, module) ? undefined : walletType
}

/**
 * The permission list as it reads for the whitelabel's own money with the platform: its chip pool, its platform
 * sharing terms and its platform settlement balance. Those are gated on agents-module domains (credit.management,
 * agents.credit, agents.sharing), but they are the whitelabel's own, not its agents', and overall money stays when
 * agents are off (owner, 2026-12-10); the topbar wallet reads them for every Whitelabel Admin. Only the agents
 * switch is lifted: every other off module stays refused, and nothing is granted that was not held.
 */
export function ignoringAgentsSwitch(perms: readonly PermissionEntry[] | null | undefined): PermissionEntry[] {
  const list = perms ?? []
  return withModulesOff(list, modulesOffIn(list).filter((m) => m !== 'agents'))
}

/**
 * Whether a referral link does nothing while the whitelabel's switches stand, as the player site's signup treats it
 * (owner, 2026-12-10): a player's code while referrals are off, an agent's link while agents are off.
 */
export function referralLinkSwitchedOff(
  link: { userId?: number | string | null; agentId?: string | null },
  off: readonly AdminModule[]
): boolean {
  if (link.agentId) return off.includes('agents')
  return off.includes('referrals')
}

/**
 * The off products an agent's allowed domains would gain: in `next` but not in `current`. A product the agent
 * already holds is kept while its module is off (the panel hides it and sends it back unchanged), so switching the
 * module on again restores it.
 */
export function addedOffProducts(
  next: readonly string[] | null | undefined,
  current: readonly string[] | null | undefined,
  off: readonly AdminModule[]
): AdminModule[] {
  const had = new Set((current ?? []).map((d) => String(d).toLowerCase()))
  const added = new Set((next ?? []).map((d) => String(d).toLowerCase()).filter((d) => !had.has(d)))
  return PRODUCT_MODULES.filter((p) => off.includes(p) && added.has(p))
}

/**
 * `next` with every off product the agent already holds put back, as stored. While a product is off the panel does
 * not show it, so an edit must not take it away (nor narrow the agent's subtree by it); switching the module on
 * again gives it back.
 */
export function keepHeldOffProducts(
  next: readonly string[],
  current: readonly string[] | null | undefined,
  off: readonly AdminModule[]
): string[] {
  const nextLower = new Set(next.map((d) => String(d).toLowerCase()))
  const keep = (current ?? []).filter((d) => {
    const lower = String(d).toLowerCase()
    return off.includes(lower as AdminModule) && !nextLower.has(lower)
  })
  return [...next, ...keep]
}
