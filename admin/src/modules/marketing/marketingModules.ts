/**
 * Marketing's choices under the modules switched off for the whitelabel (owner 2026-12-10): a product that is off is
 * no domain choice, Signup bonuses and the Signup CPA referral rule need registration, Referral Deposit bonuses need
 * referrals, and casino game bundles need casino (and bonuses). A value a record already holds stays offered, so an
 * existing campaign or rule still shows what it is.
 */
import { PRODUCT_MODULES, type AdminModule } from '@/shared/core/adminModules'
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

/** Casino game bundles (a bonus's games) exist only while casino and bonuses are both on. */
export function casinoBundlesOn(off: readonly AdminModule[] = modulesOffNow()): boolean {
  return !off.includes('casino') && !off.includes('bonuses')
}
