/**
 * Marketing's choices under the modules switched off for the whitelabel (owner 2026-12-10): a product that is off is
 * no domain choice, Signup bonuses and the Signup CPA referral rule need registration, Referral Deposit bonuses need
 * referrals, a bonus's casino game bundles need casino (and bonuses), and the Bundles pages need bonuses and any
 * product. A value a record already holds stays offered, so an existing campaign or rule still shows what it is.
 */
import { PRODUCT_MODULES, productsOn, type AdminModule } from '@/shared/core/adminModules'
import { modulesOffNow } from '@/shared/core/moduleAccessStore'

const isOffProduct = (value: string, off: readonly AdminModule[]) =>
  (PRODUCT_MODULES as readonly string[]).includes(value.toLowerCase()) && off.includes(value.toLowerCase() as AdminModule)

/** Domain options without the products that are off ('' / All / Global stay), keeping the held value. */
export function productOptionsOn<T extends { value: string }>(
  options: readonly T[],
  off: readonly AdminModule[] = modulesOffNow(),
  held?: string | null,
): T[] {
  return options.filter((option) => option.value === held || !isOffProduct(option.value, off))
}

/** Bonus types: Signup needs registration, Referral Deposit referrals; the held type stays. */
export function bonusTypeOptionsOn<T extends { value: string }>(
  options: readonly T[],
  off: readonly AdminModule[] = modulesOffNow(),
  held?: string | null,
): T[] {
  return options.filter((option) => option.value === held
    || !((option.value === 'signup' && off.includes('registration')) || (option.value === 'referral_deposit' && off.includes('referrals'))))
}

/** Referral reward or rule types: Signup CPA needs registration, unless it is already chosen. */
export function signupOptionsOn<T extends { value: string }>(
  options: readonly T[],
  off: readonly AdminModule[] = modulesOffNow(),
  held: readonly string[] = [],
): T[] {
  return options.filter((option) => option.value !== 'SIGNUP_CPA' || !off.includes('registration') || held.includes(option.value))
}

/**
 * Referral losing types (owner 2026-12-14): Casino Losing needs casino, Sports Losing sports, and Total Losing both,
 * unless the type is already held (a program's mode, a rule's own type).
 */
export function losingOptionsOn<T extends { value: string }>(
  options: readonly T[],
  off: readonly AdminModule[] = modulesOffNow(),
  held: readonly string[] = [],
): T[] {
  const needs: Record<string, readonly AdminModule[]> = {
    CASINO_LOSING: ['casino'],
    SPORTS_LOSING: ['sports'],
    TOTAL_LOSING: ['casino', 'sports'],
  }
  return options.filter((option) => held.includes(option.value) || !(needs[option.value] ?? []).some((module) => off.includes(module)))
}

/** Casino game bundles (a bonus's games) exist only while casino and bonuses are both on. */
export function casinoBundlesOn(off: readonly AdminModule[] = modulesOffNow()): boolean {
  return !off.includes('casino') && !off.includes('bonuses')
}

/**
 * The Bundles pages (/bonuses/bundles and its editor) and their menu row: bundles hold the games of any product, so
 * they stay while bonuses and at least one product are on. Each page offers only the products still on.
 */
export function bundlesOn(off: readonly AdminModule[] = modulesOffNow()): boolean {
  return !off.includes('bonuses') && productsOn(off).length > 0
}

/** Whether a bundle of this domain may show: not one of a product that is off. */
export function bundleDomainOn(domain: string, off: readonly AdminModule[] = modulesOffNow()): boolean {
  return !isOffProduct(domain, off)
}

/** The bundles without those of a product that is off, whatever the server answered. */
export function bundlesOfProductsOn<T extends { domain: string }>(bundles: readonly T[], off: readonly AdminModule[] = modulesOffNow()): T[] {
  return bundles.filter((bundle) => bundleDomainOn(bundle.domain, off))
}
