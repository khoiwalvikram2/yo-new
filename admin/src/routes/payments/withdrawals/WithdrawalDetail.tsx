import { useQuery } from '@apollo/client'
import { ADMIN_WITHDRAWAL_HISTORY } from '@/lib/graphql/withdrawalHistory'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { StatusPill } from '@/ui/components/StatusPill'
import { PlayerSection } from '../queue/PlayerSection'
import { Callout, CopyAll, Hint, NoteSection, Section, Slip, SlipRow, Timeline } from '../queue/RequestParts'
import {
  payoutStatusLabel,
  payoutStatusTone,
  payToText,
  withdrawalStatusLabel,
  type GatewayPayoutActions,
  type WithdrawalHistoryEntry,
  type WithdrawalRequest,
} from '../withdrawalRequestsModel'

const WHEN = 'd MMM, HH:mm'

/** An account number in groups of four, as it is read out; copied whole. */
const spaced = (value: string) => value.replace(/(.{4})/g, '$1 ').trim()

function PayTo({ account }: { account: NonNullable<WithdrawalRequest['account']> }) {
  const upi = account.method === 'UPI'
  const number = account.accountNumber?.trim() || ''
  return (
    <Section title="Pay to" sub={upi ? 'UPI' : account.method === 'BANK' ? 'Bank account' : account.method} aside={<CopyAll value={payToText(account)} />}>
      {account.deletedAt ? (
        <Callout><b>The player deleted this account</b> after asking. Check with them before you pay.</Callout>
      ) : null}
      <Slip>
        {account.accountHolderName ? <SlipRow label="Name" value={account.accountHolderName} copy={account.accountHolderName} /> : null}
        {number ? <SlipRow label={upi ? 'UPI ID' : 'Account number'} value={upi ? number : spaced(number)} copy={number} mono /> : null}
        {account.ifscCode ? <SlipRow label="IFSC" value={account.ifscCode} copy={account.ifscCode} mono /> : null}
        {account.bankName ? <SlipRow label="Bank" value={account.bankName} /> : null}
      </Slip>
    </Section>
  )
}

function Payout({ request, ready }: { request: WithdrawalRequest; ready: boolean }) {
  const payout = request.gatewayPayout
  if (!payout) {
    return (
      <Section title="WeLivePay payout">
        <Hint>Send it through WeLivePay (IMPS) instead of paying by hand. Once sent, WeLivePay manages it.</Hint>
      </Section>
    )
  }
  return (
    <Section title="WeLivePay payout">
      <Slip>
        <SlipRow label="Status" value={<StatusPill tone={payoutStatusTone(payout.status)} icon={null}>{payoutStatusLabel(payout.status)}</StatusPill>} />
        <SlipRow label="Payout reference" value={payout.orderId} copy={payout.orderId} mono />
        <SlipRow label="UTR" value={payout.utr || '—'} copy={payout.utr} mono />
        {payout.failureReason ? <SlipRow label="Gateway note" value={payout.failureReason} /> : null}
      </Slip>
      <Hint>
        {ready
          ? 'WeLivePay settles it; the status updates here. A failed payout can be sent again with the same reference, so the player is never paid twice.'
          : 'Select this request’s whitelabel to send, refresh or reject its payout.'}
      </Hint>
    </Section>
  )
}

/** The request's own history (adminWithdrawalHistory), after "Asked". */
function History({ request }: { request: WithdrawalRequest }) {
  const { formatDateTime } = useFormatDate()
  const { data } = useQuery<{ adminWithdrawalHistory?: WithdrawalHistoryEntry[] }>(ADMIN_WITHDRAWAL_HISTORY, {
    variables: { id: request.id },
    fetchPolicy: 'network-only',
  })
  const entries = data?.adminWithdrawalHistory ?? []
  const items = [
    { key: 'asked', title: 'Asked', sub: formatDateTime(request.createdAt, WHEN) },
    ...entries.map((entry, index) => {
      const who = entry.reviewerId && entry.reviewerId === request.reviewerId ? request.reviewerName : null
      const parts = [entry.reviewedAt ? formatDateTime(entry.reviewedAt, WHEN) : null, who, entry.note].filter(Boolean)
      return { key: String(index), title: withdrawalStatusLabel(entry.status), sub: parts.join(' · ') || '—' }
    }),
  ]
  return <Timeline items={items} />
}

/** Pay to → WeLivePay payout → the player's note → Player → History (pay.js body() for a withdrawal). */
export function WithdrawalDetail({ request, payout, ready }: {
  request: WithdrawalRequest
  payout: GatewayPayoutActions | null
  ready: boolean
}) {
  const pending = request.status === 'PENDING'
  return (
    <>
      {request.account ? <PayTo account={request.account} /> : null}
      {payout?.show ? <Payout request={request} ready={ready} /> : null}
      <NoteSection note={request.note} pending={pending} />
      <PlayerSection user={request.user} />
      {pending ? null : <History key={request.id} request={request} />}
    </>
  )
}
