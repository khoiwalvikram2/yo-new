/**
 * A whitelabel's module switches (app_configs sportsEnabled … registerEnabled), as they apply to that whitelabel's
 * own staff and agents in the admin. Owner, 2026-12-10: a module that is off must not show, or answer, anywhere for
 * the whitelabel's admins and their downline. A Super Admin is never limited by them.
 *
 * Copy of shared/src/access/adminModules.ts (the admin panel does not import shared/); keep the two in step. The
 * route map at the end is the panel's own.
 */

export const ADMIN_MODULES = ['sports', 'casino', 'matka', 'agents', 'referrals', 'bonuses', 'registration'] as const
export type AdminModule = (typeof ADMIN_MODULES)[number]

/** The three betting products. */
export const PRODUCT_MODULES = ['sports', 'casino', 'matka'] as const
export type ProductModule = (typeof PRODUCT_MODULES)[number]

export interface ModuleFeatureFlags {
  sportsEnabled?: boolean | null
  casinoEnabled?: boolean | null
  matkaEnabled?: boolean | null
  agentsEnabled?: boolean | null
  referralsEnabled?: boolean | null
  bonusesEnabled?: boolean | null
  registerEnabled?: boolean | null
}

const FLAG: Record<AdminModule, keyof ModuleFeatureFlags> = {
  sports: 'sportsEnabled',
  casino: 'casinoEnabled',
  matka: 'matkaEnabled',
  agents: 'agentsEnabled',
  referrals: 'referralsEnabled',
  bonuses: 'bonusesEnabled',
  registration: 'registerEnabled',
}

/** The modules a whitelabel has switched off. A missing switch is on, as in the database default. */
export function modulesOffFrom(flags: ModuleFeatureFlags | null | undefined): AdminModule[] {
  if (!flags) return []
  return ADMIN_MODULES.filter((module) => flags[FLAG[module]] === false)
}

/**
 * The permission domains each module owns. A check on one of these, or on any domain below it
 * ("sports" covers "sports.events"), is refused while the module is off, whatever grants it.
 */
export const MODULE_PERMISSION_DOMAINS: Record<AdminModule, readonly string[]> = {
  sports: ['sports', 'reporting.sports'],
  casino: ['casino', 'reporting.casino'],
  matka: ['matka', 'worli', 'reporting.matka'],
  agents: [
    'agents',
    'agent',
    'credit',
    'chips',
    'commission',
    'settlement',
    'settlements',
    'players.credit',
    'players.move-agent',
    'reporting.agent-overview',
    'reporting.agents-commission',
    'reporting.agents-performance',
  ],
  referrals: ['referrals', 'referral', 'players.referral-bonus'],
  bonuses: ['bonuses', 'bonus', 'promotions', 'players.bonuses', 'players.specialBonus', 'reporting.bonus-overview'],
  registration: [],
}

function owns(owned: string, domain: string): boolean {
  return domain === owned || domain.startsWith(`${owned}.`)
}

/** Whether a permission domain belongs to one of the given modules. */
export function isDomainInModules(domain: string, modules: readonly AdminModule[]): boolean {
  if (!domain || modules.length === 0) return false
  return modules.some((module) => MODULE_PERMISSION_DOMAINS[module].some((owned) => owns(owned, domain)))
}

/** The module a permission domain belongs to, if any. */
export function moduleOfDomain(domain: string): AdminModule | null {
  return ADMIN_MODULES.find((module) => MODULE_PERMISSION_DOMAINS[module].some((owned) => owns(owned, domain))) ?? null
}

export type PermissionEntry = { domain: string; actions: string[] }

/**
 * A marker entry carried inside a caller's permission list; its actions name the modules that are off. It travels
 * with the list (copies, spreads, the AI assistant's ctx), so every check that reads the list sees it.
 */
export const MODULES_OFF_DOMAIN = '__modules_off'

/** The permission list with the marker for these modules (replacing any earlier marker). */
export function withModulesOff<T extends PermissionEntry>(perms: readonly T[], modules: readonly AdminModule[]): (T | PermissionEntry)[] {
  const rest = perms.filter((p) => p.domain !== MODULES_OFF_DOMAIN)
  if (modules.length === 0) return rest
  return [...rest, { domain: MODULES_OFF_DOMAIN, actions: [...modules] }]
}

/** The modules a permission list marks as off. */
export function modulesOffIn(perms: readonly PermissionEntry[] | null | undefined): AdminModule[] {
  const marker = perms?.find((p) => p.domain === MODULES_OFF_DOMAIN)
  if (!marker) return []
  return marker.actions.filter((a): a is AdminModule => (ADMIN_MODULES as readonly string[]).includes(a))
}

/** Whether a check on this domain must be refused because its module is off for the caller. */
export function isBlockedByModulesOff(perms: readonly PermissionEntry[] | null | undefined, domain: string): boolean {
  return isDomainInModules(domain, modulesOffIn(perms))
}

/** The products still on, in their usual order. */
export function productsOn(modulesOff: readonly AdminModule[]): ProductModule[] {
  return PRODUCT_MODULES.filter((p) => !modulesOff.includes(p))
}

/** An agent's allowed domains with the products that are off removed. */
export function allowedDomainsOn<T extends string>(allowed: readonly T[] | null | undefined, modulesOff: readonly AdminModule[]): T[] {
  return (allowed ?? []).filter((d) => !modulesOff.includes(String(d).toLowerCase() as AdminModule))
}

/**
 * The admin routes each module owns. A path equal to one of these, or below it, shows "module off" while the
 * module is off. Mixed pages (dashboard, bet list, P&L, players) are not listed: they hide the module's parts.
 */
export const MODULE_ROUTE_PREFIXES: Record<AdminModule, readonly string[]> = {
  sports: ['/sports', '/sports-exchange', '/config/sports-advanced', '/reporting/sports'],
  casino: ['/casino', '/reporting/casino'],
  matka: ['/matka', '/reporting/matka'],
  agents: [
    '/agents',
    '/credit',
    '/settlement',
    '/commission',
    '/reporting/agents',
    '/reporting/agent-overview',
    '/agent/credit',
    '/agent/commission',
    // An agent's own link: signup through it follows the agents switch, so the page does too (owner 2026-12-12).
    '/agent/referral',
  ],
  referrals: ['/referrals'],
  bonuses: ['/bonuses', '/bonus-awards'],
  registration: [],
}

/** The module that owns an admin path, if any. */
export function moduleOfPath(pathname: string): AdminModule | null {
  const path = (pathname || '/').replace(/\/+$/, '') || '/'
  return (
    ADMIN_MODULES.find((module) =>
      MODULE_ROUTE_PREFIXES[module].some((prefix) => path === prefix || path.startsWith(`${prefix}/`)),
    ) ?? null
  )
}

export const MODULE_LABELS: Record<AdminModule, string> = {
  sports: 'Sports Exchange',
  casino: 'Casino',
  matka: 'Matka',
  agents: 'Agents',
  referrals: 'Referrals',
  bonuses: 'Bonuses',
  registration: 'User Registration',
}
