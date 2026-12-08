/**
 * The columns of the two QTech lists on the player profile: QT's game rounds and QT's wallet transactions.
 * Every field QT sends has a place; paired facts (a round and its provider round, a game and its id) share a
 * two-line cell so the table stays readable.
 */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import { Button } from '@/ui/components/Button'
import type { DataTableColumn } from '@/ui/components/DataTable'
import { StatusPill } from '@/ui/components/StatusPill'
import { QtechTwoLine as TwoLine, QtechWhen, type QtechDateFormat } from './QtechCells'
import {
  qtechJackpot,
  qtechLabel,
  qtechMoneyTone,
  qtechSignedAmount,
  qtechStatusLabel,
  qtechStatusTone,
  qtechTransactionSign,
  type FormatAmount,
  type QtechMoneyTone,
  type QtechRound,
  type QtechTransaction,
} from './qtechModel'
import styles from './Qtech.module.css'

export interface QtechTableContext extends QtechDateFormat {
  formatAmount: FormatAmount
  /** Opens QT's record of a round in the drawer. */
  onOpenRound: (roundId: string) => void
}

const DASH = '—'
const TONE_CLASS: Record<QtechMoneyTone, string | undefined> = { pos: styles.pos, neg: styles.neg, flat: undefined }

const dash = <span className={styles.sub}>{DASH}</span>

const figure = (value: ReactNode, className?: string) => <span className={clsx(styles.figure, className)}>{value}</span>

export function qtechRoundColumns(ctx: QtechTableContext): DataTableColumn<QtechRound>[] {
  const amount = (value: number, row: QtechRound) => figure(ctx.formatAmount(value, row.currency || undefined))
  return [
    { key: 'initiated', header: 'Started', minWidth: 110, cell: (row) => <QtechWhen value={row.initiated} ctx={ctx} /> },
    { key: 'completed', header: 'Ended', minWidth: 110, cell: (row) => <QtechWhen value={row.completed} ctx={ctx} /> },
    { key: 'round', header: 'Round', minWidth: 170, cell: (row) => <TwoLine main={row.roundId} sub={row.gameProviderRoundId} mainTitle /> },
    { key: 'game', header: 'Game', minWidth: 170, cell: (row) => <TwoLine main={row.gameName ?? row.gameId} sub={row.gameName ? row.gameId : null} mainTitle /> },
    {
      key: 'provider',
      header: 'Provider',
      minWidth: 130,
      cell: (row) => <TwoLine main={row.gameProvider} sub={row.gameCategory ? qtechLabel(row.gameCategory) : null} />,
    },
    {
      key: 'client',
      header: 'Client',
      cell: (row) => (
        <TwoLine
          main={row.gameClientType ? qtechLabel(row.gameClientType) : null}
          sub={row.device ? qtechLabel(row.device) : null}
        />
      ),
    },
    { key: 'totalBet', header: 'Bet', align: 'right', cell: (row) => amount(row.totalBet, row) },
    { key: 'totalPayout', header: 'Payout', align: 'right', cell: (row) => amount(row.totalPayout, row) },
    {
      key: 'net',
      header: 'Player Result',
      align: 'right',
      cell: (row) => figure(qtechSignedAmount(row.net, row.currency, ctx.formatAmount), clsx(styles.strong, TONE_CLASS[qtechMoneyTone(row.net)])),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => <StatusPill tone={qtechStatusTone(row.status)}>{qtechStatusLabel(row.status)}</StatusPill>,
    },
    { key: 'totalBonusBet', header: 'Bonus Bet', align: 'right', cell: (row) => amount(row.totalBonusBet, row) },
    {
      key: 'totalJpContribution',
      header: 'JP Contribution',
      align: 'right',
      cell: (row) => figure(qtechJackpot(row.totalJpContribution, row.currency, ctx.formatAmount)),
    },
    {
      key: 'totalJpPayout',
      header: 'JP Payout',
      align: 'right',
      cell: (row) => figure(qtechJackpot(row.totalJpPayout, row.currency, ctx.formatAmount)),
    },
    {
      key: 'details',
      header: 'Details',
      align: 'center',
      // The list is wider than the page; View stays in reach at the right edge.
      sticky: 'end',
      cell: (row) => (
        <Button variant="link" size="xs" aria-label={`View round ${row.roundId}`} onClick={() => ctx.onOpenRound(row.roundId)}>
          View
        </Button>
      ),
    },
  ]
}

export function qtechTransactionColumns(ctx: QtechTableContext): DataTableColumn<QtechTransaction>[] {
  return [
    { key: 'created', header: 'Time', minWidth: 110, cell: (row) => <QtechWhen value={row.created} ctx={ctx} /> },
    { key: 'id', header: 'Transaction', minWidth: 170, cell: (row) => <TwoLine main={row.id} mainTitle /> },
    { key: 'type', header: 'Type', cell: (row) => qtechLabel(row.type) },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      cell: (row) => {
        const signed = qtechTransactionSign(row.type) * row.amount
        return figure(
          signed === 0 ? ctx.formatAmount(row.amount, row.currency || undefined) : qtechSignedAmount(signed, row.currency, ctx.formatAmount),
          TONE_CLASS[qtechMoneyTone(signed)],
        )
      },
    },
    {
      key: 'balance',
      header: 'Balance',
      align: 'right',
      cell: (row) => (row.balance == null ? dash : figure(ctx.formatAmount(row.balance, row.currency || undefined))),
    },
    {
      key: 'round',
      header: 'Round',
      minWidth: 170,
      cell: (row) => {
        const roundId = row.roundId?.trim()
        if (!roundId) return dash
        // The round id is the way into the round: the same drawer the Game Rounds list opens.
        return (
          <Button variant="link" size="xs" title="Open QTech's record of this round" onClick={() => ctx.onOpenRound(roundId)}>
            {roundId}
          </Button>
        )
      },
    },
    { key: 'game', header: 'Game', minWidth: 170, cell: (row) => <TwoLine main={row.gameName ?? row.gameId} sub={row.gameName ? row.gameId : null} mainTitle /> },
    {
      key: 'provider',
      header: 'Provider',
      minWidth: 130,
      cell: (row) => <TwoLine main={row.gameProvider} sub={row.gameCategory ? qtechLabel(row.gameCategory) : null} />,
    },
    {
      key: 'client',
      header: 'Client',
      cell: (row) => (
        <TwoLine
          main={row.gameClientType ? qtechLabel(row.gameClientType) : null}
          sub={row.device ? qtechLabel(row.device) : null}
        />
      ),
    },
    { key: 'betId', header: 'Bet ID', emphasis: 'id', cell: (row) => row.betId?.trim() || dash },
    { key: 'tableId', header: 'Table', emphasis: 'id', cell: (row) => row.tableId?.trim() || dash },
    {
      key: 'jpContribution',
      header: 'JP Contribution',
      align: 'right',
      cell: (row) => figure(qtechJackpot(row.jpContribution, row.currency, ctx.formatAmount)),
    },
    {
      key: 'jpPayout',
      header: 'JP Payout',
      align: 'right',
      cell: (row) => figure(qtechJackpot(row.jpPayout, row.currency, ctx.formatAmount)),
    },
  ]
}
