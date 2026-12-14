import { useState, type ReactNode } from 'react'
import { useApolloClient, useMutation, useQuery } from '@apollo/client'
import clsx from 'clsx'
import { QTECH_GW_ROUND, RESOLVE_QTECH_ROUND } from '@/lib/graphql/qtech'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { Button } from '@/ui/components/Button'
import { confirm } from '@/ui/components/confirm'
import { DescriptionList, type DescriptionListItem } from '@/ui/components/DescriptionList'
import { LoadingState } from '@/ui/components/LoadingState'
import { Notice } from '@/ui/components/Notice'
import { NumberField } from '@/ui/components/NumberField'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { Textarea } from '@/ui/components/Textarea'
import { toast } from '@/ui/components/toast'
import { qtechMoneyTone, qtechSignedAmount, qtechStatusLabel, type QtechRoundDetail } from './qtechModel'
import {
  qtechResolutionSummary,
  qtechSettlePreview,
  type QtechGwRound,
  type QtechResolveAction,
  type QtechResolveResult,
} from './qtechResolveModel'
import styles from './Qtech.module.css'

export interface QtechResolvePanelProps {
  playerId: string
  roundId: string
  /** QT's record of the round, when it could be read: its total payout is offered as the figure to settle with. */
  qtRound: QtechRoundDetail | null
}

const ACTIONS = [
  { value: 'SETTLE', label: 'Settle' },
  { value: 'VOID', label: 'Void' },
] as const

/**
 * GW's side of a QTech round, and for a round QT left open the Super Admin's way to close it (owner
 * 2026-12-14): settle it with the round's total payout, or void it and refund the stakes. Shown only to the
 * Super Admin; for a round with nothing open and nothing done by hand it shows nothing.
 */
export function QtechResolvePanel({ playerId, roundId, qtRound }: QtechResolvePanelProps) {
  const client = useApolloClient()
  const { formatAmount } = useCurrency()
  const { formatDate, formatTime } = useFormatDate()
  const { data, loading, error, refetch } = useQuery<{ qtechGwRound: QtechGwRound }>(QTECH_GW_ROUND, {
    variables: { playerId, roundId },
    fetchPolicy: 'network-only',
    errorPolicy: 'all',
    notifyOnNetworkStatusChange: true,
  })
  const [resolveRound] = useMutation<{ resolveQtechRound: QtechResolveResult }>(RESOLVE_QTECH_ROUND)
  const [action, setAction] = useState<QtechResolveAction>('SETTLE')
  const [payout, setPayout] = useState<number | null>(null)
  const [reason, setReason] = useState('')

  const gw = data?.qtechGwRound ?? null
  const when = (value: string) => `${formatDate(value, 'dd MMM yyyy')}, ${formatTime(value, 'HH:mm:ss')}`
  const section = (body: ReactNode) => (
    <DescriptionList.Section title="Resolve in GW" aria-label="Resolve in GW">
      <div className={styles.resolve}>{body}</div>
    </DescriptionList.Section>
  )

  if (loading && !gw) return section(<LoadingState label="Loading GW's record of this round" />)
  if (error && !gw) {
    return section(
      <Notice tone="error" title="GW's record of this round could not be loaded" action={<Button size="sm" onClick={() => void refetch().catch(() => undefined)}>Retry</Button>}>
        {error.message}
      </Notice>,
    )
  }
  if (!gw) return null

  const currency = gw.currency || undefined
  const done = gw.adminResolution
  if (gw.openBets.length === 0) {
    if (!done) return null
    return section(
      <Notice tone="info" title={qtechResolutionSummary(done, gw.currency, formatAmount)}>
        {`Reason: ${done.reason}. By ${done.actorId}, ${when(done.at)}. Money QTech sends later for this round is not paid; the admins are alerted instead.`}
      </Notice>,
    )
  }

  const oldest = gw.openBets.reduce((min, b) => (b.placedAt < min ? b.placedAt : min), gw.openBets[0].placedAt)
  const facts: DescriptionListItem[] = [
    { term: 'Open bets', value: String(gw.openBets.length) },
    { term: 'Open stake', value: <span className={styles.figure}>{formatAmount(gw.totalStake, currency)}</span> },
    ...(gw.interimPaid > 0
      ? [{ term: 'Already paid by QTech', value: <span className={styles.figure}>{formatAmount(gw.interimPaid, currency)}</span> }]
      : []),
    { term: 'Placed', value: when(oldest) },
  ]

  if (gw.block) {
    return section(
      <>
        <DescriptionList items={facts} />
        <Notice tone="warn" title="This round cannot be resolved yet">{gw.block}</Notice>
      </>,
    )
  }

  const preview = qtechSettlePreview(gw, payout)
  const reasonOk = reason.trim().length >= 3
  const canSubmit = reasonOk && (action === 'VOID' || preview.ok)
  const qtStillOpen = qtRound != null && !qtRound.completed

  async function submit() {
    if (!gw) return
    const settle = action === 'SETTLE'
    const description = settle && preview.ok
      ? `${formatAmount(preview.credit, currency)} goes into the player's cash now. The round reads as ${preview.status === 'won' ? 'won' : 'lost'}, player result ${qtechSignedAmount(preview.net, gw.currency, formatAmount)}. Money QTech sends later for this round will not be paid.`
      : `${formatAmount(gw.totalStake, currency)} goes back into the player's cash and the round reads as void. Money QTech sends later for this round will not be paid.`
    await confirm({
      title: settle ? 'Settle this QTech round?' : 'Void this QTech round?',
      description,
      confirmLabel: settle ? 'Settle round' : 'Void round',
      tone: settle ? 'default' : 'danger',
      onConfirm: async () => {
        const result = await resolveRound({
          variables: { input: { playerId, roundId, action, payout: settle ? payout : null, reason: reason.trim() } },
        })
        const answer = result.data?.resolveQtechRound
        if (!answer) throw new Error('The round could not be resolved. Please try again.')
        toast({
          tone: 'ok',
          title: settle ? 'Round settled' : 'Round voided',
          message: `${formatAmount(answer.credited, currency)} credited to the player's cash.`,
        })
        setPayout(null)
        setReason('')
        // The drawer's own record and the list behind it both changed.
        await client.refetchQueries({ include: 'active' }).catch(() => undefined)
      },
    })
  }

  return section(
    <>
      <DescriptionList items={facts} />
      <SegmentedControl label="Action" value={action} options={ACTIONS} onChange={setAction} size="sm" />
      {action === 'SETTLE' ? (
        <>
          <NumberField
            label="Round total payout"
            value={payout}
            onChange={setPayout}
            min={0}
            precision={2}
            error={!preview.ok ? preview.message : undefined}
            help={qtRound
              ? `QTech shows a total payout of ${formatAmount(qtRound.totalPayout, qtRound.currency || currency)}${qtStillOpen ? ` (round ${qtechStatusLabel(qtRound.status).toLowerCase()}, not ended)` : ''}. Enter 0 for a loss.`
              : "QTech's record could not be read here. Take the total payout from QTech's back office; enter 0 for a loss."}
          />
          {qtRound ? (
            <div>
              <Button variant="link" size="xs" onClick={() => setPayout(qtRound.totalPayout)}>Use QTech's figure</Button>
            </div>
          ) : null}
          {preview.ok ? (
            <p className={styles.preview} aria-live="polite">
              <span>{preview.status === 'won' ? 'Won' : 'Lost'}</span>
              <span>
                Player result{' '}
                <span className={clsx(styles.figure, styles.strong, qtechMoneyTone(preview.net) === 'pos' ? styles.pos : qtechMoneyTone(preview.net) === 'neg' ? styles.neg : undefined)}>
                  {qtechSignedAmount(preview.net, gw.currency, formatAmount)}
                </span>
              </span>
              <span>
                Credited now <span className={clsx(styles.figure, styles.strong)}>{formatAmount(preview.credit, currency)}</span>
              </span>
            </p>
          ) : null}
        </>
      ) : (
        <p className={styles.quiet}>
          {gw.interimPaid > 0
            ? 'QTech already paid part of this round, so it cannot be voided. Settle it with its total payout.'
            : `Every open stake goes back into the player's cash: ${formatAmount(gw.totalStake, currency)}.`}
        </p>
      )}
      <Textarea label="Reason" value={reason} onChange={setReason} help="Kept in the audit log with your name." autoGrow />
      <div className={styles.resolveActions}>
        <Button
          variant={action === 'VOID' ? 'danger' : 'primary'}
          size="sm"
          disabled={!canSubmit || (action === 'VOID' && gw.interimPaid > 0)}
          onClick={() => void submit()}
        >
          {action === 'SETTLE' ? 'Settle round' : 'Void round'}
        </Button>
      </div>
    </>,
  )
}
