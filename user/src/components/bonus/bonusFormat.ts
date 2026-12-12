import { formatAmount, getDefaultLocale } from '@/lib/currency'
import type { CurrencyCode } from '@/types'
import type { WageringWallet } from './bonusHistoryRows'

/** How the Bonus History page and its confirmations write a bonus's terms (client spec, owner 2026-12-12). */

const releaseTypeLabels: Record<string, string> = {
  bonus_amount_only: 'Bonus Amount Only',
  total_bonus_wallet: 'Total Bonus Wallet',
}

export function releaseTypeLabel(type?: string | null): string {
  return type ? releaseTypeLabels[type] || type : '-'
}

/** A main-wallet card's release: only the bonus amount, straight into the main wallet (owner 2026-12-12). */
export const MAIN_WALLET_RELEASE_LABEL = 'Paid to Main Wallet'

export function wageringWalletLabel(wallet: WageringWallet): string {
  return wallet === 'main' ? 'Main Wallet' : 'Bonus Wallet'
}

const positive = (value?: number | null) => typeof value === 'number' && Number.isFinite(value) && value > 0

/** "10x · ₹10,000"; "None" when the card needs no wagering. */
export function formatWageringRequirement(wagering?: number | null, wageringAmount?: number | null, currency?: string): string {
  const parts: string[] = []
  if (positive(wagering)) parts.push(`${wagering}x`)
  if (positive(wageringAmount)) parts.push(formatAmount(wageringAmount as number, currency as CurrencyCode))
  return parts.length > 0 ? parts.join(' · ') : 'None'
}

/** "05 Dec 2026", or "05 Dec 2026, 10:30 am" with the time. */
export function formatBonusDate(iso: string, withTime = false): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString(getDefaultLocale(), withTime
    ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' })
}
