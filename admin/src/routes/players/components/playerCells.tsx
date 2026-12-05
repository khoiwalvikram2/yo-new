import type { ReactNode } from 'react'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { chipTone, refPnlNote, roundChips, type ChipAccount } from '@/modules/chips'
import { Money, type MoneyUnits } from '@/ui/components/Money'
import { StatusPill } from '@/ui/components/StatusPill'
import { cellApplies, isCreditPlayer, type PlayerColumn, type SearchPlayer } from '../playersSearchModel'
import styles from '../PlayersSearch.module.css'

export const MASK = '••••'
const DASH = '—'

const unitsFor = (currency?: string | null): MoneyUnits => (currency ?? 'INR') === 'INR' ? 'indian' : 'western'

/** Amounts through the kit's Money: cash converted into the shown currency, chips in the whitelabel's currency
 *  as the server keeps them (spec 2026-11-02 §2). Both keep the paise, as the list always showed them. */
export function usePlayerMoney(convert: (amount: number) => number) {
  const { getCurrencySymbol, selectedCurrency } = useCurrency()
  const cash = (value: number | null | undefined): ReactNode => value == null ? DASH
    : <Money value={convert(Number(value))} symbol={getCurrencySymbol()} units={unitsFor(selectedCurrency)} decimals={2} />
  const chips = (value: number, currency?: string | null): ReactNode =>
    <Money value={roundChips(value)} symbol={getCurrencySymbol(currency || undefined)} units={unitsFor(currency ?? selectedCurrency)} decimals={2} />
  return { cash, chips }
}

/** A gain reads "+" in green, a loss "−" in red (Money writes the minus). */
export function signed(value: number, amount: ReactNode): ReactNode {
  const tone = chipTone(value)
  return <span className={tone === 'gain' ? styles.positive : tone === 'loss' ? styles.negative : undefined}>{tone === 'gain' ? '+' : null}{amount}</span>
}

/** One primary line and at most one quiet line under it. */
export function line(primary: ReactNode, sub?: ReactNode): ReactNode {
  return <span className={styles.line}><span className={styles.primary}>{primary}</span>{sub ? <span className={styles.sub}>{sub}</span> : null}</span>
}

export function playerStatus(status?: string | null) {
  return status === 'ACTIVE' ? { tone: 'ok' as const, word: 'Active' } : status === 'SUSPENDED' ? { tone: 'neg' as const, word: 'Suspended' } : { tone: 'neutral' as const, word: 'Inactive' }
}

export interface CellContext {
  money: ReturnType<typeof usePlayerMoney>
  canViewWallet: boolean
  canViewCredit: boolean
  /** Opens the player's details drawer. */
  onOpen: (player: SearchPlayer) => void
}

/** A credit player's balance is its chips; anyone else's is the cash wallet, with the bonus under it when there is one. */
export function balanceOf(u: SearchPlayer, { money, canViewWallet, canViewCredit }: CellContext): { value: ReactNode; sub?: ReactNode } {
  if (isCreditPlayer(u.playerType)) return u.chips ? { value: canViewCredit ? money.chips(u.chips.balance, u.chips.currency) : MASK, sub: 'Chips' } : { value: DASH }
  if (!canViewWallet) return { value: MASK }
  if (!u.wallet) return { value: DASH }
  return { value: money.cash(u.wallet.balance), sub: u.wallet.bonus ? <>Bonus {money.cash(u.wallet.bonus)}</> : undefined }
}

function chipCell(chips: ChipAccount | null | undefined, visible: boolean, render: (chips: ChipAccount) => ReactNode) {
  if (!chips) return DASH
  return visible ? render(chips) : MASK
}

/** One cell of the list: one line, with at most one quiet line under it. */
export function playerCell(column: PlayerColumn, u: SearchPlayer, context: CellContext): ReactNode {
  const { money, canViewWallet, canViewCredit, onOpen } = context
  const stats = u.stats
  if (!cellApplies(column, u.playerType)) return DASH
  switch (column) {
    case 'Player': return <span className={styles.line}>
      <button type="button" className={styles.nameButton} onClick={() => onOpen(u)}>{u.name || u.username || DASH}</button>
      <span className={styles.sub}>{u.username ? '@' + u.username : 'ID ' + u.id}</span>
    </span>
    case 'Status': { const { tone, word } = playerStatus(u.status); return <StatusPill tone={tone}>{word}</StatusPill> }
    case 'Balance': { const { value, sub } = balanceOf(u, context); return line(value, sub) }
    case 'Deposits': return canViewWallet ? money.cash(stats?.totalDeposits) : MASK
    case 'Withdrawals': return canViewWallet ? money.cash(stats?.totalWithdrawals) : MASK
    case 'P/L': return !canViewWallet ? MASK : stats?.profitLoss == null ? DASH : signed(stats.profitLoss, money.cash(stats.profitLoss))
    case 'Credit ref': return chipCell(u.chips, canViewCredit, chips => money.chips(chips.creditReference, chips.currency))
    case 'Ref P/L': return chipCell(u.chips, canViewCredit, chips => line(signed(chips.refPnl, money.chips(chips.refPnl, chips.currency)), refPnlNote(chips.refPnl)))
  }
}
