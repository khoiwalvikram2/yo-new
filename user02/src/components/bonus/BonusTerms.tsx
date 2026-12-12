import { formatAmount } from '@/lib/currency'
import type { CurrencyCode } from '@/types'
import { formatBonusDate, formatWageringRequirement, releaseTypeLabel } from './bonusFormat'

/**
 * A bonus card's terms as the confirmations show them before anything is activated (client spec, owner 2026-12-12):
 * Bonus Name, Bonus Amount, Wagering, Release Type, Expiry. Styled by .bon-modal .bon-terms (styles/account/bonus.css).
 */
export type BonusTermsInfo = {
  name: string
  amount: number
  currency?: string
  /** The campaign's wagering multiple (10 -> "10x"). */
  wagering?: number | null
  /** The wagering the card needs, as an amount. */
  wageringAmount?: number | null
  releaseType?: string | null
  expiresAt?: string | null
}

export function BonusTerms({ bonus }: { bonus: BonusTermsInfo }) {
  const rows: [string, string][] = [
    ['Bonus Name', bonus.name],
    ['Bonus Amount', formatAmount(bonus.amount, bonus.currency as CurrencyCode)],
    ['Wagering', formatWageringRequirement(bonus.wagering, bonus.wageringAmount, bonus.currency)],
    ['Release Type', releaseTypeLabel(bonus.releaseType)],
    ['Expiry', bonus.expiresAt ? formatBonusDate(bonus.expiresAt) : 'No expiry'],
  ]
  return (
    <dl className="bon-terms">
      {rows.map(([label, value]) => (
        <div key={label} className="bon-terms-row">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
