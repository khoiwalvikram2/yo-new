import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import clsx from 'clsx'
import { StatusPill } from '@/ui/components/StatusPill'
import { sentenceCase } from '@/routes/sports/pageText'
import {
  betOutcome,
  betStatusLabel,
  betStatusTone,
  betWalletLabel,
  formatPL,
  isBackSide,
  isBonusWalletLabel,
  outcomeTone,
  plTone,
  type BetFigureTone,
  type BetItem,
  type MatkaBetItem,
  type SportsBetItem,
} from '../betListModel'
import styles from '../BetListPage.module.css'

/** The table's cells and the details drawer's values share these pieces. */

export type FormatAmount = (value: number, currency?: string) => string

const PL_CLASS: Record<BetFigureTone, string> = {
  pos: styles.pos,
  neg: styles.neg,
  zero: styles.zero,
}

const OUTCOME_CLASS = {
  pos: clsx(styles.outcome, styles.pos),
  neg: clsx(styles.outcome, styles.neg),
  dim: styles.outcomeDim,
} as const

/** The legacy empty cell: a dim dash. */
export function Dash() {
  return <span className={styles.dimText}>—</span>
}

export function StatusBadge({ status }: { status: string }) {
  return <StatusPill tone={betStatusTone(status)}>{betStatusLabel(status)}</StatusPill>
}

/** Back and lay keep the exchange's own colours (the owner's choice); the word reads in sentence case. */
export function SideBadge({ side }: { side?: string | null }) {
  if (!side) return <Dash />
  return (
    <span className={clsx(styles.tag, isBackSide(side) ? styles.hueBlu : styles.hueAmb)}>
      {sentenceCase(side)}
    </span>
  )
}

export function WalletBadge({ walletType }: { walletType?: string | null }) {
  const label = betWalletLabel(walletType)
  return <span className={clsx(styles.tag, isBonusWalletLabel(label) && styles.hueAmb)}>{label}</span>
}

export function PLCell({ value, currency, formatAmount }: { value: number | null; currency: string; formatAmount: FormatAmount }) {
  if (value == null) return <Dash />
  return <span className={PL_CLASS[plTone(value)]}>{formatPL(value, currency, formatAmount)}</span>
}

export function AmountCell({
  value,
  currency,
  formatAmount,
  bold,
}: {
  value: number | null | undefined
  currency: string
  formatAmount: FormatAmount
  bold?: boolean
}) {
  if (value == null) return <Dash />
  return (
    <span className={clsx(styles.amount, bold && styles.amountStrong)}>
      {formatAmount(Number(value), currency)}
    </span>
  )
}

/** One primary line and, when there is one, a quieter line under it. */
export function TwoLines({ primary, secondary, title }: { primary: ReactNode; secondary?: ReactNode; title?: string }) {
  if (!secondary) {
    return <span className={clsx(styles.keyText, styles.truncate, styles.mediumCell)} title={title}>{primary}</span>
  }
  return (
    <span className={styles.stack}>
      <span className={clsx(styles.keyText, styles.truncate, styles.mediumCell)} title={title}>{primary}</span>
      <span className={clsx(styles.secondary, styles.truncate, styles.mediumCell)}>{secondary}</span>
    </span>
  )
}

/** The player's name (ink, a link to the profile when the bet names a player id) and the phone under it. */
export function PlayerCell({ row }: { row: BetItem }) {
  const label = row.userName ?? row.userId ?? '—'
  const title = row.userName ?? row.userId ?? undefined
  const name = row.userId ? (
    <Link
      to={`/players/profile/${row.userId}`}
      className={clsx(styles.playerLink, styles.truncate, styles.nameCell)}
      title={title}
    >
      {label}
    </Link>
  ) : (
    <span className={clsx(styles.keyText, styles.truncate, styles.nameCell)} title={title}>
      {label}
    </span>
  )
  if (!row.userPhone) return name
  return (
    <span className={styles.stack}>
      {name}
      <span className={styles.secondary}>{row.userPhone}</span>
    </span>
  )
}

export function OutcomeText({ status, includeVoid }: { status: string; includeVoid?: boolean }) {
  const outcome = betOutcome(status, includeVoid)
  if (!outcome) return <Dash />
  return <span className={OUTCOME_CLASS[outcomeTone(outcome)]}>{outcome}</span>
}

export function SportsResultCell({ row }: { row: SportsBetItem }) {
  const outcome = betOutcome(row.status)
  if (!outcome && !row.eventResult) return <Dash />
  return (
    <span className={styles.stack}>
      {row.eventResult ? <span className={styles.keyText}>{row.eventResult}</span> : null}
      {outcome ? <span className={OUTCOME_CLASS[outcomeTone(outcome)]}>{outcome}</span> : null}
    </span>
  )
}

export function MatkaResultCell({ row }: { row: MatkaBetItem }) {
  if (row.result) return <span className={clsx(styles.mono, styles.keyText)}>{row.result}</span>
  return <OutcomeText status={row.status} />
}
