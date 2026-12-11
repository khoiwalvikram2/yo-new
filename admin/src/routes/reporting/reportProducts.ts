/**
 * The betting products a report may show its caller. Owner 2026-12-10: a product switched off for the
 * whitelabel shows in no report (no tab, filter option, card or column), whoever the caller is; an agent is
 * further held to its own allowedDomains (all three when it has no list, as the legacy pages assumed).
 * Presentation only: the server scopes every figure itself.
 */
import { ADMIN_MODULES, PRODUCT_MODULES, productsOn, type AdminModule, type ProductModule } from '@/shared/core/adminModules'
import { modulesOffNow } from '@/shared/core/moduleAccessStore'

export function reportProducts(
  isAgent: boolean,
  allowedDomains?: readonly string[] | null,
  off: readonly AdminModule[] = modulesOffNow(),
): ProductModule[] {
  const on = productsOn(off)
  if (!isAgent) return on
  const allowed = (allowedDomains ?? PRODUCT_MODULES).map((domain) => String(domain).toLowerCase())
  return on.filter((product) => allowed.includes(product))
}

/** A filter's options without those whose value names a module that is off (Sports, Casino, Agents …). */
export function withoutOffModuleOptions<T extends { value: string }>(
  options: readonly T[],
  off: readonly AdminModule[] = modulesOffNow(),
): readonly T[] {
  if (off.length === 0) return options
  return options.filter((option) => {
    const value = option.value.toLowerCase()
    return !((ADMIN_MODULES as readonly string[]).includes(value) && off.includes(value as AdminModule))
  })
}
