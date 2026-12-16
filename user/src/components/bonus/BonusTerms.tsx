import { formatAmount } from '@/lib/currency'
import type { CurrencyCode } from '@/types'
import { formatBonusDate, formatWageringRequirement, MAIN_WALLET_RELEASE_LABEL, releaseTypeLabel, wageringWalletLabel } from './bonusFormat'
import { isMainWalletCard, isRollOver, wageringWalletOf } from './bonusHistoryRows'

/**
 * A bonus card's terms as the confirmations show them before anything is activated (client spec, owner 2026-12-12):
 * Bonus Name, Bonus Amount, Wagering, Wagering Wallet (Roll Over cards only), Release Type, Expiry. A main-wallet card's
 * Release Type is "Paid to Main Wallet". Styled by .bon-modal .bon-terms (styles/account/bonus.css).
 */
export type BonusTermsInfo = {
  name: string
  amount: number
  currency?: string
  /** The campaign's wagering multiple (10 -> "10x"). */
  wagering?: number | null
  /** The wagering the card needs, as an amount (for a main-wallet card the server's deposit x wagering). */
  wageringAmount?: number | null
  releaseType?: string | null
  expiresAt?: string | null
  /** 'roll_over', 'instant_cash', 'instant_otp'; only a Roll Over card names its wagering wallet. */
  distributionType?: string | null
  /** 'bonus' or 'main' (see bonusHistoryRows.WageringWallet); null or missing means 'bonus'. */
  wageringWallet?: string | null
}

export function BonusTerms({ bonus }: { bonus: BonusTermsInfo }) {
  const wallet: [string, string][] = isRollOver(bonus.distributionType)
    ? [['Wagering Wallet', wageringWalletLabel(wageringWalletOf(bonus.wageringWallet))]]
    : []
  const rows: [string, string][] = [
    ['Bonus Name', bonus.name],
    ['Bonus Amount', formatAmount(bonus.amount, bonus.currency as CurrencyCode)],
    ['Wagering', formatWageringRequirement(bonus.wagering, bonus.wageringAmount, bonus.currency)],
    ...wallet,
    ['Release Type', isMainWalletCard(bonus) ? MAIN_WALLET_RELEASE_LABEL : releaseTypeLabel(bonus.releaseType)],
    ['Expiry', bonus.expiresAt ? formatBonusDate(bonus.expiresAt, true) : 'No expiry'],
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
