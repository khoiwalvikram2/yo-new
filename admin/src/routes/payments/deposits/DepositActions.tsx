import { useState } from 'react'
import { useMutation, type ApolloQueryResult } from '@apollo/client'
import { APPROVE_DEPOSIT_REQUEST, REJECT_DEPOSIT_REQUEST } from '@/lib/graphql/deposits'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { toast } from '@/ui/components/toast'
import { ActionButton, Confirm, FootNote, Grow, ViewOnlyNote, type ConfirmAnswer } from '../queue/ActionBar'
import { errorMessageOr } from '../withdrawalRequestsModel'
import {
  canReviewDeposit,
  DEPOSIT_APPROVE_REASONS,
  DEPOSIT_REJECT_REASONS,
  type DepositRequest,
} from '../depositRequestsModel'

const DOMAIN = 'payments.deposits'
const ANY_ACTION = [{ domain: DOMAIN, actions: ['approve', 'reject'] }]
const APPROVE = [{ domain: DOMAIN, actions: ['approve'] }]
const REJECT = [{ domain: DOMAIN, actions: ['reject'] }]

type ListResult = ApolloQueryResult<{ adminDepositRequests?: { items?: DepositRequest[] } }>

/** The deposit's action bar (pay.js foot()): Reject on the left, apart; Approve ₹x, whose confirm needs a remark.
 *  A gateway pay-in is credited by WeLivePay and has no buttons. Keyed by request. */
export function DepositActions({ request, refetch, advance, hold }: {
  request: DepositRequest
  refetch: () => Promise<ListResult>
  /** After Approve or Reject: open the next request; true when there is one. */
  advance: (id: string) => boolean
  /** Show the request as the server now has it. */
  hold: (request: DepositRequest) => void
}) {
  const { formatAmount } = useCurrency()
  const [mode, setMode] = useState<'approve' | 'reject' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [approve] = useMutation(APPROVE_DEPOSIT_REQUEST, { context: { skipNotification: true } })
  const [reject] = useMutation(REJECT_DEPOSIT_REQUEST, { context: { skipNotification: true } })

  // Only a pending request has a bar; a gateway pay-in gets a line instead of buttons.
  if (request.status !== 'PENDING') return null
  if (!canReviewDeposit(request)) return <FootNote>Credited by WeLivePay when the player pays. Nothing to do here.</FootNote>

  const amount = formatAmount(request.amount, request.currency)
  const name = request.user?.name || 'the player'
  const bonus = request.method === 'CRYPTO' && Number(request.cryptoBonusAmount ?? 0) > 0
    ? formatAmount(Number(request.cryptoBonusAmount), request.currency)
    : null

  const review = async (kind: 'approve' | 'reject', { remark }: ConfirmAnswer) => {
    if (busy) return
    setBusy(true)
    setError(null)
    const field = kind === 'approve' ? 'approveDepositRequest' : 'rejectDepositRequest'
    try {
      const run = kind === 'approve' ? approve : reject
      const result = await run({ variables: { input: { id: request.id, note: kind === 'approve' ? remark : remark || null } } })
      const reply = result.data?.[field] as { success?: boolean; message?: string; depositRequest?: Partial<DepositRequest> } | undefined
      if (!reply?.success) throw new Error(reply?.message || `Failed to ${kind} deposit request`)
      void refetch().catch(() => {})
      const next = advance(request.id)
      const done = kind === 'approve' ? `Approved · ${amount} credited to ${name}` : `Rejected · ${name}`
      toast({ message: `${done}${next ? ' · next one open' : ''}`, tone: 'ok' })
    } catch (problem) {
      // Another reviewer may have settled it: read it again and show it as it stands.
      const refreshed = await refetch().catch(() => null)
      const now = refreshed?.data?.adminDepositRequests?.items?.find((item) => item.id === request.id)
      if (now && now.status !== request.status) {
        hold(now)
        toast({ message: errorMessageOr(problem, 'This deposit was already reviewed'), tone: 'warn' })
      } else {
        setError(errorMessageOr(problem, `Failed to ${kind} deposit request`))
      }
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'approve') {
    return (
      <Confirm key="approve" title={`Approve and credit ${amount}?`} tone="primary" goLabel="Approve and credit" busy={busy} error={error}
        sub={bonus ? `It goes into ${name}'s wallet at once, with a ${bonus} crypto bonus.` : `It goes into ${name}'s wallet at once.`}
        chips={DEPOSIT_APPROVE_REASONS} field={{ placeholder: 'Remark (needed)', required: true }}
        onBack={() => { setMode(null); setError(null) }} onGo={(answer) => void review('approve', answer)} />
    )
  }
  if (mode === 'reject') {
    return (
      <Confirm key="reject" title={`Reject ${amount} from ${name}?`} tone="danger" goLabel="Reject" busy={busy} error={error}
        sub="The player’s wallet is not touched. The reason is saved with the request."
        chips={DEPOSIT_REJECT_REASONS} field={{ placeholder: 'Reason (optional)' }}
        onBack={() => { setMode(null); setError(null) }} onGo={(answer) => void review('reject', answer)} />
    )
  }
  return (
    <RBACGuard required={ANY_ACTION} fallback={<ViewOnlyNote verb="approve" />}>
      <RBACGuard required={REJECT} fallback={null}><ActionButton tone="danger" onClick={() => setMode('reject')}>Reject</ActionButton></RBACGuard>
      <Grow />
      <RBACGuard required={APPROVE} fallback={null}><ActionButton tone="primary" onClick={() => setMode('approve')}>Approve {amount}</ActionButton></RBACGuard>
    </RBACGuard>
  )
}
