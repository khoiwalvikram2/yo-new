import { useState } from 'react'
import { AlertTriangle, Download, Maximize2, Share2 } from 'lucide-react'
import ModalSurface from '@/components/modals/ModalSurface'
import { formatAmount } from '@/lib/currency'
import { CRYPTO_COIN, cryptoNetworkWarning, formatUsdt } from '@/lib/cryptoDeposit'
import { CopyableField, CryptoBonusBadge, CryptoBonusSummary, CryptoCoinBadge, type PaymentMethod } from './PaymentMethodCard'

interface DepositPayBoxProps {
  method: PaymentMethod
  /** The deposit amount (wallet currency) */
  amount: number
  /** A crypto wallet: the USDT to send for the amount, or null */
  usdtToSend: number | null
  /** Two or more accounts are listed: the player marks the one they paid to (one radio group, `group`). */
  selectable?: boolean
  selected?: boolean
  onSelect?: () => void
  group?: string
}

/** What the share sheet gets besides the QR: the account the player pays to. */
function shareText(method: PaymentMethod) {
  if (method.upiId) return `UPI ID: ${method.upiId}`
  if (method.walletAddress) return `${CRYPTO_COIN}${method.network ? ` (${method.network})` : ''} address: ${method.walletAddress}`
  return method.displayName || method.name
}

/**
 * One account in one box (owner 2026-12-16): its name and limits, each detail on a row with its copy button, then the
 * QR with full screen, share (where the browser can) and download beside it. A wallet QR stays dark-on-white in both
 * themes. The page lists every account of the open type in these boxes, one below the other; with two or more, the
 * head carries "Paid to this account", so the deposit records the account the player paid to.
 */
export function DepositPayBox({ method, amount, usdtToSend, selectable = false, selected = false, onSelect, group }: DepositPayBoxProps) {
  const [zoom, setZoom] = useState(false)
  const isCrypto = method.type === 'crypto'
  const qrName = isCrypto ? 'Wallet QR Code' : 'Payment QR'
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const name = method.displayName || method.name
  const limits = [method.minAmount != null ? `Min ${formatAmount(method.minAmount)}` : null, method.maxAmount != null ? `Max ${formatAmount(method.maxAmount)}` : null].filter(Boolean)
  const rows: Array<[string, string | undefined]> = method.type === 'upi'
    ? [['UPI ID', method.upiId], ['Display Name', method.displayName]]
    : method.type === 'bank'
      ? [['Bank Name', method.bankName], ['Account Holder', method.accountHolderName], ['Account Number', method.accountNumber], ['IFSC Code', method.ifscCode], ['Branch', method.branch]]
      : []

  const share = async () => {
    if (!method.qrUrl) return
    let file: File | null = null
    try {
      const blob = await (await fetch(method.qrUrl)).blob()
      file = new File([blob], 'payment-qr.png', { type: blob.type || 'image/png' })
    } catch {
      file = null // the image cannot be read here: the text alone is shared
    }
    const text = shareText(method)
    try {
      await navigator.share(file && navigator.canShare?.({ files: [file] }) ? { files: [file], text } : { text })
    } catch {
      // the player closed the share sheet
    }
  }

  return (
    <div className={`dep-paybox${selectable ? (selected ? ' is-selected' : ' is-other') : ''}`}>
      <div className="dep-paybox-head">
        <div className="dep-paybox-title">
          <h4 className="dep-paybox-name">{name}</h4>
          {limits.length > 0 && <span className="dep-paybox-limits">{limits.join(' · ')}</span>}
        </div>
        {selectable && (
          <label className="dep-paybox-pick">
            <input type="radio" name={group} checked={selected} onChange={() => onSelect?.()} />
            <span>Paid to this account</span>
          </label>
        )}
      </div>
      {isCrypto && (
        <div className="dep-crypto-meta">
          <CryptoCoinBadge network={method.network} />
          <CryptoBonusBadge percent={method.cryptoBonusPercent} />
          {method.cryptoRate != null && <span className="dep-crypto-rate">1 {CRYPTO_COIN} = {formatAmount(method.cryptoRate)}</span>}
        </div>
      )}

      <div className="dep-paybox-rows">
        {rows.map(([label, value]) => value ? <CopyableField key={label} label={label} value={value} row /> : null)}
        {isCrypto && method.walletAddress && <CopyableField label="Wallet Address" value={method.walletAddress} wrap row />}
        {isCrypto && usdtToSend !== null && <CopyableField label="Amount to Send" value={formatUsdt(usdtToSend)} copyValue={usdtToSend.toFixed(2)} row />}
      </div>
      {isCrypto && usdtToSend !== null && <CryptoBonusSummary amount={amount} percent={method.cryptoBonusPercent} />}

      {method.qrUrl && (
        <div className="dep-pay-qr">
          <img src={method.qrUrl} alt={qrName} className={isCrypto ? 'is-scan' : undefined} />
          <div className="dep-qr-actions">
            <button type="button" className="dep-qr-action" onClick={() => setZoom(true)} aria-label="View QR full screen" title="View QR full screen">
              <Maximize2 aria-hidden="true" />
            </button>
            {canShare && (
              <button type="button" className="dep-qr-action" onClick={() => void share()} aria-label="Share QR" title="Share QR">
                <Share2 aria-hidden="true" />
              </button>
            )}
            <a className="dep-qr-action" href={method.qrUrl} download={`payment-qr-${method.id}.png`} target="_blank" rel="noopener noreferrer" aria-label="Download QR" title="Download QR">
              <Download aria-hidden="true" />
            </a>
          </div>
        </div>
      )}

      {isCrypto && (
        <p className="dep-warn" role="note">
          <AlertTriangle aria-hidden="true" />
          <span>{cryptoNetworkWarning(method.network)}. Funds sent on another network cannot be recovered.</span>
        </p>
      )}

      {zoom && method.qrUrl && (
        <ModalSurface open onClose={() => setZoom(false)} title={qrName} titleId="dep-qr-zoom-title" size="md" className="dep-modal dep-qr-modal">
          <div className="nova-modal-body dep-qr-zoom">
            <img src={method.qrUrl} alt={qrName} />
          </div>
        </ModalSurface>
      )}
    </div>
  )
}
