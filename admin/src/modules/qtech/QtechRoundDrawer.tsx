import { useMemo, type ReactNode } from 'react'
import { useQuery } from '@apollo/client'
import clsx from 'clsx'
import { QTECH_ROUND_DETAIL } from '@/lib/graphql/qtech'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { Button } from '@/ui/components/Button'
import { DescriptionList, type DescriptionListItem } from '@/ui/components/DescriptionList'
import { Drawer } from '@/ui/components/Drawer'
import { EmptyState } from '@/ui/components/EmptyState'
import { LoadingState } from '@/ui/components/LoadingState'
import { Notice } from '@/ui/components/Notice'
import { StatusPill } from '@/ui/components/StatusPill'
import {
  qtechFailure,
  qtechJackpot,
  qtechLabel,
  qtechMoneyTone,
  qtechSignedAmount,
  qtechStatusLabel,
  qtechStatusTone,
  qtechTransactionSign,
  type FormatAmount,
  type QtechMoneyTone,
  type QtechRoundDetail,
  type QtechRoundTransaction,
} from './qtechModel'
import { useCanResolveQtech } from './qtechRoundContext'
import { QtechResolvePanel } from './QtechResolvePanel'
import styles from './Qtech.module.css'

export interface QtechRoundDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The player the round is read for. The server returns the round only when QT says it is this player's. */
  playerId: string | null
  roundId: string | null
}

type FormatWhen = (value: string | null | undefined) => string

const TONE_CLASS: Record<QtechMoneyTone, string | undefined> = { pos: styles.pos, neg: styles.neg, flat: undefined }

const text = (value: string | null | undefined): ReactNode => value?.trim() || '—'
const id = (value: string | null | undefined): ReactNode =>
  value?.trim() ? <span className={styles.id}>{value}</span> : '—'

function roundItems(round: QtechRoundDetail, when: FormatWhen): DescriptionListItem[] {
  return [
    { term: 'Round ID', value: id(round.roundId) },
    { term: 'Status', value: <StatusPill tone={qtechStatusTone(round.status)}>{qtechStatusLabel(round.status)}</StatusPill> },
    { term: 'Provider round', value: id(round.gameProviderRoundId) },
    { term: 'Client round', value: id(round.gameClientRoundId) },
    { term: 'Started', value: when(round.initiated) },
    { term: 'Ended', value: when(round.completed) },
    { term: 'Device', value: qtechLabel(round.device) },
    { term: 'Client type', value: qtechLabel(round.gameClientType) },
    { term: 'Bonus type', value: qtechLabel(round.bonusType) },
    { term: 'Table', value: id(round.tableId) },
  ]
}

function gameItems(round: QtechRoundDetail): DescriptionListItem[] {
  return [
    { term: 'Game', value: text(round.gameName) },
    { term: 'Game ID', value: id(round.gameId) },
    { term: 'Provider', value: text(round.gameProvider) },
    { term: 'Category', value: qtechLabel(round.gameCategory) },
  ]
}

function moneyItems(round: QtechRoundDetail, format: FormatAmount): DescriptionListItem[] {
  const currency = round.currency || undefined
  const figure = (value: ReactNode, className?: string) => <span className={clsx(styles.figure, className)}>{value}</span>
  return [
    { term: 'Total bet', value: figure(format(round.totalBet, currency)) },
    { term: 'Total payout', value: figure(format(round.totalPayout, currency)) },
    {
      term: 'Player result',
      value: figure(qtechSignedAmount(round.net, currency, format), clsx(styles.strong, TONE_CLASS[qtechMoneyTone(round.net)])),
    },
    { term: 'Bonus bet', value: figure(format(round.totalBonusBet, currency)) },
    { term: 'Jackpot contribution', value: figure(qtechJackpot(round.totalJpContribution, currency, format)) },
    { term: 'Jackpot payout', value: figure(qtechJackpot(round.totalJpPayout, currency, format)) },
    { term: 'Currency', value: text(round.currency) },
  ]
}

/**
 * The round's wallet transactions as a list. Every drawer is 360-480px wide, so a table of eight columns
 * would need a sideways scroll the drawer has no bar for; each transaction gets three short lines instead.
 */
function Transactions({ round, format, when }: { round: QtechRoundDetail; format: FormatAmount; when: FormatWhen }) {
  if (round.transactions.length === 0) return <p className={styles.quiet}>QTech lists no transactions for this round.</p>
  const currency = round.currency
  return (
    <ul className={styles.txns} role="list" aria-label="Round transactions">
      {round.transactions.map((row) => <Transaction key={row.id} row={row} currency={currency} format={format} when={when} />)}
    </ul>
  )
}

function Transaction({ row, currency, format, when }: {
  row: QtechRoundTransaction
  currency: string | null | undefined
  format: FormatAmount
  when: FormatWhen
}) {
  const signed = qtechTransactionSign(row.type) * row.amount
  const facts: Array<[string, ReactNode]> = [['Txn ID', id(row.id)]]
  if (row.betId?.trim()) facts.push(['Bet ID', id(row.betId)])
  if (row.jpContribution) facts.push(['JP contribution', <span className={styles.figure}>{format(row.jpContribution, currency || undefined)}</span>])
  if (row.jpPayout) facts.push(['JP payout', <span className={styles.figure}>{format(row.jpPayout, currency || undefined)}</span>])
  return (
    <li className={styles.txn}>
      <div className={styles.txnLine}>
        <span className={styles.txnType}>{qtechLabel(row.type)}</span>
        <span className={clsx(styles.figure, styles.strong, TONE_CLASS[qtechMoneyTone(signed)])}>
          {signed === 0 ? format(row.amount, currency || undefined) : qtechSignedAmount(signed, currency, format)}
        </span>
      </div>
      <div className={styles.txnLine}>
        <span className={styles.sub}>{when(row.created)}</span>
        <StatusPill tone={qtechStatusTone(row.status)}>{qtechStatusLabel(row.status)}</StatusPill>
      </div>
      <div className={styles.txnFacts}>
        {facts.map(([label, value]) => (
          <span key={label} className={styles.txnFact}>
            <span className={styles.sub}>{label}</span>
            {value}
          </span>
        ))}
      </div>
    </li>
  )
}

function ResultLinks({ round }: { round: QtechRoundDetail }) {
  const links = [
    { href: round.gameResultUrl, label: 'Open result page' },
    { href: round.gameResultJsonUrl, label: 'Open result JSON' },
  ].filter((link): link is { href: string; label: string } => Boolean(link.href))
  if (links.length === 0) return <p className={styles.quiet}>QTech sent no result link for this round.</p>
  return (
    <div className={styles.links}>
      {links.map((link) => (
        <a key={link.label} className={styles.link} href={link.href} target="_blank" rel="noopener noreferrer">
          {link.label}
        </a>
      ))}
    </div>
  )
}

function RoundBody({ round }: { round: QtechRoundDetail }) {
  const { formatAmount } = useCurrency()
  const { formatDate, formatTime } = useFormatDate()
  const when: FormatWhen = useMemo(
    () => (value) => (value ? `${formatDate(value, 'dd MMM yyyy')}, ${formatTime(value, 'HH:mm:ss')}` : '—'),
    [formatDate, formatTime],
  )
  return (
    <>
      <DescriptionList.Section title="Round" aria-label="Round">
        <DescriptionList items={roundItems(round, when)} />
      </DescriptionList.Section>
      <DescriptionList.Section title="Game" aria-label="Game">
        <DescriptionList items={gameItems(round)} />
      </DescriptionList.Section>
      <DescriptionList.Section title="Money" aria-label="Money">
        <DescriptionList items={moneyItems(round, formatAmount)} />
      </DescriptionList.Section>
      <DescriptionList.Section title="Result" aria-label="Result">
        <ResultLinks round={round} />
      </DescriptionList.Section>
      <DescriptionList.Section title="Transactions" aria-label="Transactions">
        <Transactions round={round} format={formatAmount} when={when} />
      </DescriptionList.Section>
    </>
  )
}

/**
 * QT's own record of one round: the round, its game, the money, the result links and every wallet transaction
 * in it. Read when the drawer opens; a closed drawer asks for nothing.
 */
export function QtechRoundDrawer({ open, onOpenChange, playerId, roundId }: QtechRoundDrawerProps) {
  const ready = open && Boolean(playerId) && Boolean(roundId)
  const { data, loading, error, refetch } = useQuery<{ qtechRoundDetail: QtechRoundDetail | null }>(QTECH_ROUND_DETAIL, {
    variables: { playerId, roundId },
    skip: !ready,
    // QT is the record: a round still in play changes, so every opening reads it again.
    fetchPolicy: 'network-only',
    errorPolicy: 'all',
    notifyOnNetworkStatusChange: true,
  })
  const round = data?.qtechRoundDetail ?? null
  const failure = error ? qtechFailure(error) : null
  // The Super Admin's settle / void of a round QT left open. Shown once QT's answer is in (or failed), so the
  // panel can offer QT's total payout; it works without it too.
  const canResolve = useCanResolveQtech()
  const resolvePanel = ready && canResolve && !loading && playerId && roundId
    ? <QtechResolvePanel playerId={playerId} roundId={roundId} qtRound={round} />
    : null

  let body: ReactNode
  if (loading) {
    body = <LoadingState label="Loading QTech round" />
  } else if (failure?.notConfigured) {
    body = (
      <Notice tone="warn" title="QTech is not set up on this server">
        The QTech reporting keys are missing on the admin server, so QTech's records cannot be read here.
      </Notice>
    )
  } else if (failure) {
    body = (
      <Notice
        tone="error"
        title="QTech round could not be loaded"
        action={failure.retry ? <Button size="sm" onClick={() => void refetch().catch(() => undefined)}>Retry</Button> : undefined}
      >
        {failure.message}
      </Notice>
    )
  } else if (!round) {
    body = (
      <EmptyState
        title="QTech has no record of this round"
        description="QTech may no longer hold it, or the round belongs to another player."
      />
    )
  } else {
    body = <RoundBody round={round} />
  }

  return (
    <Drawer
      title="QTech round"
      sub={roundId ? <span className={styles.id}>{roundId}</span> : undefined}
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
    >
      <div className={styles.drawerBody}>
        {resolvePanel}
        {body}
      </div>
    </Drawer>
  )
}
