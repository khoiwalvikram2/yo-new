import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { StatusPill } from '@/ui/components/StatusPill'
import { DepositRequestsProofPreview } from '../components/DepositRequestsProof'
import { PlayerSection } from '../queue/PlayerSection'
import { Callout, CopyField, NoteSection, Section, Slip, SlipRow, Timeline } from '../queue/RequestParts'
import styles from '../queue/detail.module.css'
import {
  cryptoDepositSummary,
  depositMethodLabel,
  depositStatusLabel,
  gatewayStatusLabel,
  hasDepositProof,
  shortTxHash,
  utrMatchText,
  type DepositRequest,
} from '../depositRequestsModel'

const WHEN = 'd MMM, HH:mm'
const spaced = (value: string) => value.replace(/(.{4})/g, '$1 ').trim()

/** The screenshot beside the UTR, the UTR checked against other deposits, the reference and the method. */
function CheckPayment({ request }: { request: DepositRequest }) {
  const utr = request.utr?.trim() || ''
  const used = utrMatchText(request.utrMatches)
  return (
    <Section title="Check the payment">
      <div className={styles.check}>
        {hasDepositProof(request) ? (
          <div className={styles.proof}>
            <DepositRequestsProofPreview key={request.id} requestId={request.id} />
            <span className={styles.proofHint}>Tap to enlarge</span>
          </div>
        ) : (
          <div className={styles.noProof}><b>No screenshot</b><span>The player did not attach one</span></div>
        )}
        <div>
          <span className={styles.utrLabel}>UTR</span>
          {utr ? (
            <>
              <div className={styles.utr}>{spaced(utr)}<CopyField value={utr} label="UTR" /></div>
              {used
                ? <Callout><b>This UTR was used before</b> {used}</Callout>
                : <p className={styles.okLine}>UTR not used on another deposit</p>}
            </>
          ) : <div className={styles.utr}>—</div>}
          {request.referenceId ? <SlipRow label="Reference" value={request.referenceId} copy={request.referenceId} mono /> : null}
          <SlipRow label="Method" value={depositMethodLabel(request.method)} />
        </div>
      </div>
    </Section>
  )
}

function CryptoPayment({ request }: { request: DepositRequest }) {
  const { formatAmount } = useCurrency()
  const summary = cryptoDepositSummary(request, formatAmount)
  return (
    <Section title="Crypto payment">
      <Slip>
        <SlipRow label="To receive" value={summary.usdt} />
        <SlipRow label="Network" value={summary.network} />
        <SlipRow label="Rate" value={summary.rate} />
        {summary.bonus ? <SlipRow label="Bonus" value={summary.bonus} /> : null}
        <SlipRow label="TxID" value={summary.txHash ? shortTxHash(summary.txHash) : '—'} copy={summary.txHash} mono />
      </Slip>
      {summary.explorerUrl ? (
        <p className={styles.hint}><a className={styles.link} href={summary.explorerUrl} target="_blank" rel="noopener noreferrer">View on explorer ↗</a></p>
      ) : null}
    </Section>
  )
}

function GatewayPayment({ gateway }: { gateway: NonNullable<DepositRequest['gateway']> }) {
  const { formatDateTime } = useFormatDate()
  const tone = gateway.status === 'success' ? 'ok' : gateway.status === 'pending' ? 'neutral' : 'muted'
  return (
    <Section title="Payment gateway">
      <Slip>
        <SlipRow label="Provider" value={gateway.provider === 'WELIVEPAY' ? `WeLivePay · ${gateway.gatewayName}` : gateway.gatewayName || gateway.provider} />
        <SlipRow label="Order" value={gateway.orderId} copy={gateway.orderId} mono />
        <SlipRow label="Payment" value={<StatusPill tone={tone} icon={null}>{gatewayStatusLabel(gateway.status)}</StatusPill>} />
        {gateway.txnRef ? <SlipRow label="Gateway UTR" value={gateway.txnRef} copy={gateway.txnRef} mono /> : null}
        {gateway.expiresAt ? <SlipRow label="Checkout expires" value={formatDateTime(gateway.expiresAt, WHEN)} /> : null}
      </Slip>
    </Section>
  )
}

/** Check the payment (or its crypto or gateway part) → note → Player → History (pay.js body() for a deposit). */
export function DepositDetail({ request }: { request: DepositRequest }) {
  const { formatDateTime } = useFormatDate()
  const pending = request.status === 'PENDING'
  const reviewed = [request.reviewedAt ? formatDateTime(request.reviewedAt, WHEN) : null, request.reviewerName].filter(Boolean).join(' · ')
  return (
    <>
      {request.gateway ? <GatewayPayment gateway={request.gateway} />
        : request.method === 'CRYPTO' ? <CryptoPayment request={request} />
          : <CheckPayment request={request} />}
      <NoteSection note={request.note} pending={pending} />
      <PlayerSection user={request.user} />
      {pending ? null : (
        <Timeline items={[
          { key: 'asked', title: 'Asked', sub: formatDateTime(request.createdAt, WHEN) },
          { key: 'reviewed', title: depositStatusLabel(request.status), sub: reviewed || '—' },
        ]} />
      )}
    </>
  )
}
