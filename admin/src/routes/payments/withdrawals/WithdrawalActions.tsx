import { useState } from 'react'
import { useMutation, type ApolloQueryResult } from '@apollo/client'
import {
  REFRESH_WELIVEPAY_PAYOUT,
  REJECT_WELIVEPAY_PAYOUT,
  SEND_WELIVEPAY_PAYOUT,
  SET_WITHDRAWAL_STATUS,
} from '@/lib/graphql/withdrawals'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { toast } from '@/ui/components/toast'
import { accountTail } from '../queueModel'
import { ActionButton, Confirm, FootNote, Grow, ViewOnlyNote, type ConfirmAnswer, type ConfirmProps } from '../queue/ActionBar'
import {
  buildRejectPayoutVariables,
  buildSetWithdrawalStatusInput,
  errorMessageOr,
  payoutResultToast,
  rejectReasonError,
  rejectStatusFor,
  withdrawalActionMode,
  withdrawalAfterPayout,
  WITHDRAWAL_REJECT_KINDS,
  WITHDRAWAL_REJECT_REASONS,
  type GatewayPayout,
  type GatewayPayoutActions,
  type WithdrawalRequest,
} from '../withdrawalRequestsModel'

const DOMAIN = 'payments.withdrawals'
const ANY_ACTION = [{ domain: DOMAIN, actions: ['approve', 'reject'] }]
const APPROVE = [{ domain: DOMAIN, actions: ['approve'] }]
const REJECT = [{ domain: DOMAIN, actions: ['reject'] }]

type Mode = 'pay' | 'proc' | 'send' | 'reject' | 'refund'

type ListResult = ApolloQueryResult<{ adminWithdrawalRequests?: { items?: WithdrawalRequest[] } }>

export interface WithdrawalActionsProps {
  request: WithdrawalRequest
  payout: GatewayPayoutActions | null
  /** False while another payment whitelabel is selected: nothing is sent. */
  current: () => boolean
  refetch: () => Promise<ListResult>
  /** After a final action: open the next request; true when there is one. */
  advance: (id: string) => boolean
  /** Show the request as the server now has it. */
  hold: (request: WithdrawalRequest) => void
  /** After "Processing": the Processing tab, with this request still open. */
  toProcessing: (request: WithdrawalRequest) => void
}

/** The withdrawal's action bar (pay.js foot()): Reject on the left, apart; Processing; Mark as paid. WeLivePay: Pay via
 *  WeLivePay, then Refresh status and Reject and refund. Confirms open in place. Keyed by request, so a new request
 *  never inherits an open confirm. */
export function WithdrawalActions(props: WithdrawalActionsProps) {
  const { request, payout, current, refetch, advance, hold, toProcessing } = props
  const { formatAmount } = useCurrency()
  const [mode, setMode] = useState<Mode | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [setStatus] = useMutation(SET_WITHDRAWAL_STATUS, { context: { skipNotification: true } })
  const [sendPayout] = useMutation(SEND_WELIVEPAY_PAYOUT, { context: { skipNotification: true } })
  const [refreshPayout] = useMutation(REFRESH_WELIVEPAY_PAYOUT, { context: { skipNotification: true } })
  const [rejectPayout] = useMutation(REJECT_WELIVEPAY_PAYOUT, { context: { skipNotification: true } })

  const actionMode = withdrawalActionMode(request, payout)
  if (actionMode === 'none') return null

  const amount = formatAmount(request.amount, request.currency)
  const name = request.user?.name || 'the player'
  const open = (next: Mode | null) => { setMode(next); setError(null) }

  const run = async (work: () => Promise<void>) => {
    if (busy || !current()) return
    setBusy(true)
    setError(null)
    try {
      await work()
      setMode(null)
    } catch (problem) {
      const message = errorMessageOr(problem, 'The request was not updated')
      // In a confirm the reason shows under it; a bar button (Refresh status) says it in a toast.
      if (mode) setError(message)
      else toast({ message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const changeStatus = (status: string, note: string, done: string) => run(async () => {
    const result = await setStatus({ variables: { input: buildSetWithdrawalStatusInput(request.id, status, note) } })
    const reply = result.data?.setWithdrawalStatus
    if (!reply?.success) {
      // Another reviewer settled it meanwhile: the server changed nothing and answers the request as it stands.
      if (reply?.request && reply.request.status !== request.status) {
        hold({ ...request, ...reply.request })
        void refetch().catch(() => {})
        toast({ message: reply.message || 'This request was already handled', tone: 'warn' })
        return
      }
      throw new Error(reply?.message || 'Failed to update withdrawal status')
    }
    void refetch().catch(() => {})
    if (status === 'PROCESSING') {
      toast({ message: 'Marked processing', tone: 'ok' })
      toProcessing({ ...request, ...(reply.request ?? {}), status: 'PROCESSING' })
      return
    }
    const next = advance(request.id)
    toast({ message: `${done}${next ? ' · next one open' : ''}`, tone: 'ok' })
  })

  /** Shows the payout's new state: the refreshed list row when it is still listed, else the settled copy. */
  const applyPayout = async (result: GatewayPayout | undefined, options: { rejectedByAdmin?: boolean } = {}) => {
    if (!result) throw new Error('WeLivePay did not return the payout')
    const refreshed = await refetch().catch(() => null)
    const items = refreshed?.data?.adminWithdrawalRequests?.items ?? []
    return items.find((item) => item.id === request.id) ?? withdrawalAfterPayout(request, result, options)
  }

  const payoutCall = (kind: 'send' | 'refresh') => run(async () => {
    const result = kind === 'send' ? await sendPayout({ variables: { id: request.id } }) : await refreshPayout({ variables: { id: request.id } })
    const answer = (kind === 'send' ? result.data?.sendWelivepayPayout : result.data?.refreshWelivepayPayout) as GatewayPayout | undefined
    const next = await applyPayout(answer)
    toast(payoutResultToast(answer as GatewayPayout))
    hold(next)
  })

  const refund = ({ remark }: ConfirmAnswer) => {
    const problem = rejectReasonError(remark)
    if (problem) { setError(problem); return }
    void run(async () => {
      const result = await rejectPayout({ variables: buildRejectPayoutVariables(request.id, remark) })
      await applyPayout(result.data?.rejectWelivepayPayout as GatewayPayout | undefined, { rejectedByAdmin: true })
      const next = advance(request.id)
      toast({ message: `Payout rejected and refunded · ${name}${next ? ' · next one open' : ''}`, tone: 'ok' })
    })
  }

  const confirms: Record<Mode, Omit<ConfirmProps, 'onBack' | 'busy' | 'error'>> = {
    pay: {
      title: `Mark ${amount} as paid to ${name}?`, sub: 'Only once the money has left your account. The player sees it as paid.',
      field: { placeholder: 'Note (optional), e.g. IMPS ref' }, goLabel: 'Yes, paid', tone: 'primary',
      onGo: ({ remark }) => void changeStatus('COMPLETED', remark, `Marked paid · ${amount} · ${name}`),
    },
    proc: {
      title: 'Mark as processing?', sub: 'Tells the team you are paying this one, so nobody pays it twice.', goLabel: 'Mark processing', tone: 'second',
      onGo: () => void changeStatus('PROCESSING', '', 'Marked processing'),
    },
    send: request.gatewayPayout
      ? { title: 'Retry the same payout?', sub: 'Retrying keeps the same reference, so the player is never paid twice.', goLabel: 'Retry payout', tone: 'primary', onGo: () => void payoutCall('send') }
      : {
          title: `Pay ${amount} via WeLivePay?`,
          sub: `IMPS to ${request.account?.accountHolderName || name} ·· ${accountTail(request.account?.accountNumber)}. WeLivePay manages it from here.`,
          goLabel: 'Send payout', tone: 'primary', onGo: () => void payoutCall('send'),
        },
    reject: {
      title: `Reject ${amount} from ${name}?`, sub: 'Pick what happened. The reason is saved with the request.',
      choice: { label: 'What happened', options: WITHDRAWAL_REJECT_KINDS, initial: 'failed' }, chips: WITHDRAWAL_REJECT_REASONS,
      field: { placeholder: 'Reason (optional)' }, goLabel: 'Reject', tone: 'danger',
      onGo: ({ remark, kind }) => void changeStatus(rejectStatusFor(kind), remark, `Rejected · ${name}`),
    },
    refund: {
      title: `Reject and refund ${amount}?`, sub: 'Cancels the WeLivePay payout and puts the money back in the wallet.',
      chips: WITHDRAWAL_REJECT_REASONS, field: { placeholder: 'Reason (needed)', required: true }, goLabel: 'Reject and refund', tone: 'danger', onGo: refund,
    },
  }

  if (mode) return <Confirm key={mode} {...confirms[mode]} busy={busy} error={error} onBack={() => open(null)} />

  const reject = (label: string, to: Mode) => (
    <RBACGuard required={REJECT} fallback={null}><ActionButton tone="danger" onClick={() => open(to)}>{label}</ActionButton></RBACGuard>
  )
  const approve = (node: JSX.Element) => <RBACGuard required={APPROVE} fallback={null}>{node}</RBACGuard>

  let bar: JSX.Element
  if (actionMode === 'gateway') {
    const any = payout?.reject || payout?.refresh || payout?.pay
    bar = any ? (
      <>
        {payout?.reject ? reject('Reject and refund', 'refund') : null}
        <Grow />
        {payout?.refresh ? <ActionButton tone="second" disabled={busy} onClick={() => void payoutCall('refresh')}>Refresh status</ActionButton> : null}
        {payout?.pay ? approve(<ActionButton tone="primary" onClick={() => open('send')}>{payout.payLabel}</ActionButton>) : null}
      </>
    ) : <FootNote>WeLivePay settles this one; its status updates here.</FootNote>
  } else if (actionMode === 'send') {
    bar = <>{reject('Reject', 'reject')}<Grow />{approve(<ActionButton tone="primary" onClick={() => open('send')}>Pay {amount} via WeLivePay</ActionButton>)}</>
  } else {
    bar = (
      <>
        {reject('Reject', 'reject')}
        <Grow />
        {request.status === 'PENDING' ? approve(<ActionButton tone="second" onClick={() => open('proc')}>Processing</ActionButton>) : null}
        {approve(<ActionButton tone="primary" onClick={() => open('pay')}>Mark as paid</ActionButton>)}
      </>
    )
  }
  return <RBACGuard required={ANY_ACTION} fallback={<ViewOnlyNote verb="pay" />}>{bar}</RBACGuard>
}
