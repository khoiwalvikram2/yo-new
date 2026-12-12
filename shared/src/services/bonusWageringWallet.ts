/**
 * Wagering Wallet for Roll Over bonuses (owner approved 2026-12-12; migration 0026).
 *
 * A roll_over campaign of type deposit or daily_first_deposit can set wagering_wallet 'main'. Its card:
 *  - is awarded pending as any deposit card, with wagering_req = DEPOSIT amount x campaign.wagering;
 *  - on activation becomes active (activated_at stamped) with no bonus wallet credit and no ledger row;
 *  - counts only main (cash) wallet stakes placed after activated_at (bonus-wallet stakes keep counting only toward
 *    'bonus' cards); void / cancelled / refunded bets do not count;
 *  - on completion credits only its bonus amount to the main wallet (ledger meta.type bonus_main_wallet_release,
 *    wallet_ledger category bonus_transfer); the release type is ignored;
 *  - on forfeit / switch away / revoke / expiry changes status only: its money was never in the bonus wallet.
 * Every other campaign, and every card whose wagering_wallet is null (made before 0026), is 'bonus': unchanged.
 */

export type WageringWallet = 'bonus' | 'main'

/** Campaign types that may count main-wallet stakes (with distributionType roll_over). */
export const MAIN_WAGERING_WALLET_TYPES = ['deposit', 'daily_first_deposit'] as const

export const MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE =
  'Main wallet wagering is only available for Roll Over Deposit and Daily First Deposit bonuses'

/** awardBonus refuses a 'main' card with no deposit amount: its wagering is deposit x campaign.wagering. */
export const MAIN_WAGERING_WALLET_NEEDS_DEPOSIT_MESSAGE = 'A main wallet wagering bonus needs a deposit amount'

/** ledger_entries meta.type of the credit a completed 'main' card pays into the main wallet. */
export const BONUS_MAIN_WALLET_RELEASE_META_TYPE = 'bonus_main_wallet_release'

/** True when a campaign of this type and distribution type may use the main wallet. */
export function mainWageringWalletAllowed(type: string | null | undefined, distributionType: string | null | undefined): boolean {
  return distributionType === 'roll_over' && (MAIN_WAGERING_WALLET_TYPES as readonly string[]).includes(String(type ?? ''))
}

/** A card's (or campaign's) stored value as a wallet: only 'main' is main; null and anything else is 'bonus'. */
export function cardWageringWallet(value: unknown): WageringWallet {
  return value === 'main' ? 'main' : 'bonus'
}

/**
 * The value a campaign create / update stores. `requested` is the input's value (undefined when the client sent
 * none), `type` / `distributionType` the campaign's values after the change, `stored` the value before it (update).
 * An explicit 'main' the campaign may not have is refused (MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE); a missing value
 * keeps the stored one, or 'bonus' when there is none or the campaign can no longer have 'main'.
 */
export function resolveCampaignWageringWallet(args: {
  requested?: string | null
  type: string | null | undefined
  distributionType: string | null | undefined
  stored?: string | null
}): WageringWallet {
  const allowed = mainWageringWalletAllowed(args.type, args.distributionType)
  if (args.requested === 'main') {
    if (!allowed) throw new Error(MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE)
    return 'main'
  }
  if (args.requested != null) return 'bonus'
  return allowed && cardWageringWallet(args.stored) === 'main' ? 'main' : 'bonus'
}
