import {
  addDays,
  DEFAULT_ADMIN_TZ,
  formatInTimeZone,
  startOfDay,
} from '@/shared/utils/date'
import { CRYPTO_COIN, cryptoExplorerTxUrl, cryptoNetworkLabel, formatUsdt } from './cryptoWalletModel'
import { ALL_STATUSES_TAB, type QueueStatusTab } from './queueModel'

export interface DepositRequest {
  id: string
  userId: string
  amount: number
  currency: string
  method: 'BANK_TRANSFER' | 'UPI' | 'CRYPTO'
  /** The UTR; for CRYPTO, the transaction hash (TxID) the player pasted. */
  utr: string | null
  referenceId: string | null
  /** As stored: 'inline' (the screenshot is in the database), or 'manual', 'proof-missing', 'welivepay'. */
  proofKey: string
  /** The server says the request has a screenshot or a link to show; depositRequestProof reads it on demand. */
  hasProof: boolean
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
  reviewerId: string | null
  /** The reviewing admin's display name; null while pending. */
  reviewerName?: string | null
  reviewedAt: string | null
  note: string | null
  /** Other deposit requests of the whitelabel with the same UTR (trimmed, any case); empty when none. */
  utrMatches?: readonly DepositUtrMatch[]
  walletTxnId: string | null
  /** CRYPTO only: the USDT the player was asked to send. */
  cryptoAmount?: number | null
  /** CRYPTO only: deposit currency per 1 USDT when the request was made. */
  cryptoRate?: number | null
  /** CRYPTO only: the network of the wallet paid to, e.g. TRC20. */
  cryptoNetwork?: string | null
  /** CRYPTO only: the deposit bonus % in force when the request was made. */
  cryptoBonusPercent?: number | null
  /** CRYPTO only: the bonus paid into the cash wallet on approval, on top of the amount. */
  cryptoBonusAmount?: number | null
  /** CRYPTO only: the ledger entry of the bonus credit. */
  bonusWalletTxnId?: string | null
  createdAt: string
  updatedAt: string
  user: {
    id: string
    name: string
    email: string | null
    phone: string | null
  } | null
  /** Payment-gateway deposits only (WeLivePay): credited when the gateway confirms, never approved by hand. */
  gateway?: DepositGatewayInfo | null
}

export interface DepositUtrMatch {
  id: string
  status: string
  /** ISO date. */
  createdAt: string
}

/** The gateway pay-in behind a deposit (`DepositGatewayInfo`). */
export interface DepositGatewayInfo {
  provider: string
  /** Code of the gateway the pay-in used, e.g. QPC, IRISPAY. */
  gateway: string
  gatewayName: string
  /** Our order reference sent to the gateway. */
  orderId: string
  /** pending | success | expired | invalid */
  status: string
  txnRef: string | null
  /** When the checkout link expires; pending only. */
  expiresAt: string | null
}

/** The method filter's value for payment-gateway deposits; it filters by source, not by method. */
export const GATEWAY_METHOD_FILTER = 'GATEWAY'

/** A gateway deposit: credited only when the gateway confirms the payment, so it has no Approve or Reject. */
export function isGatewayDeposit(request: Pick<DepositRequest, 'gateway'> | null | undefined): boolean {
  return Boolean(request?.gateway)
}

/** Whether an admin may approve or reject the request: a pending, player-submitted one. */
export function canReviewDeposit(request: Pick<DepositRequest, 'status' | 'gateway'> | null | undefined): boolean {
  return request?.status === 'PENDING' && !isGatewayDeposit(request)
}

const GATEWAY_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: 'Awaiting payment',
  success: 'Paid',
  expired: 'Expired',
  invalid: 'Not started',
}

/** The gateway's state as the player also sees it: an unpaid checkout reads "Awaiting payment", then "Expired". */
export function gatewayStatusLabel(status: string): string {
  return GATEWAY_STATUS_LABELS[status] ?? status
}

/** A row's status: a gateway pay-in shows the gateway's state, a request its review state. */
export function depositRowStatusLabel(request: Pick<DepositRequest, 'status' | 'gateway'>): string {
  return request.gateway && request.gateway.status !== 'success'
    ? gatewayStatusLabel(request.gateway.status)
    : depositStatusLabel(request.status)
}

/** The method as a row shows it: a gateway pay-in names its gateway. */
export function depositRowMethodLabel(request: Pick<DepositRequest, 'method' | 'gateway'>): string {
  return request.gateway ? `Gateway · ${request.gateway.gatewayName}` : depositMethodLabel(request.method)
}

export interface DepositDateRange {
  from?: string
  to?: string
}

export type DepositDatePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'last7days'
  | 'last30days'
  | 'custom'

export interface DepositRequestsFilter {
  status?: string
  method?: string
  /** GATEWAY: payment-gateway deposits only (the "Payment gateway" method choice). */
  source?: 'GATEWAY'
  query?: string
  fromDate?: string
  toDate?: string
  /** Also list gateway pay-ins not yet credited (awaiting payment, expired), as the player's history does. */
  includeGatewayOrders: true
}

function calendarDate(date: Date): string {
  return formatInTimeZone(date, 'yyyy-MM-dd', DEFAULT_ADMIN_TZ)
}

function relativeCalendarDate(now: Date, days: number): string {
  return calendarDate(addDays(startOfDay(now, DEFAULT_ADMIN_TZ), days))
}

/** Resolve the preset with the same inclusive calendar windows used by the deposit filters. */
export function getDepositRangeForPreset(
  preset: DepositDatePreset,
  now: Date = new Date(),
): DepositDateRange | null {
  const today = calendarDate(now)

  if (preset === 'all') return {}
  if (preset === 'today') return { from: today, to: today }
  if (preset === 'yesterday') {
    const yesterday = relativeCalendarDate(now, -1)
    return { from: yesterday, to: yesterday }
  }
  // These ranges intentionally include today plus the prior 7 / 30 calendar dates.
  if (preset === 'last7days') return { from: relativeCalendarDate(now, -7), to: today }
  if (preset === 'last30days') return { from: relativeCalendarDate(now, -30), to: today }
  return null
}

/** Infer a known preset from a controlled date range; an incomplete range is no date filter. */
export function getDepositPresetFromRange(
  range: DepositDateRange | null | undefined,
  now: Date = new Date(),
): DepositDatePreset {
  if (!range?.from || !range.to) return 'all'

  const presets: readonly Exclude<DepositDatePreset, 'all' | 'custom'>[] = [
    'today',
    'yesterday',
    'last7days',
    'last30days',
  ]

  for (const preset of presets) {
    const candidate = getDepositRangeForPreset(preset, now)
    if (candidate?.from === range.from && candidate.to === range.to) return preset
  }

  return 'custom'
}

/** The range a status tab opens on: Pending on every date (its count is of every pending request), the others on today. */
export function depositDefaultRange(status: string, now: Date = new Date()): DepositDateRange {
  return status === 'PENDING' ? {} : getDepositRangeForPreset('today', now) ?? {}
}

/** A tab change moves a range still at the old tab's default to the new tab's; a range the operator chose stays. */
export function depositRangeOnTabChange(from: string, to: string, range: DepositDateRange, now: Date = new Date()): DepositDateRange {
  const fallback = depositDefaultRange(from, now)
  return range.from === fallback.from && range.to === fallback.to ? depositDefaultRange(to, now) : range
}

/** Build the server filter while omitting empty values and too-short search terms. */
export function buildDepositRequestFilter(
  status: string,
  method: string,
  debouncedQuery: string,
  range: DepositDateRange,
): DepositRequestsFilter {
  const trimmedQuery = debouncedQuery.trim()
  const gatewayOnly = method === GATEWAY_METHOD_FILTER

  return {
    status: status || undefined,
    method: (gatewayOnly ? '' : method) || undefined,
    ...(gatewayOnly ? { source: 'GATEWAY' as const } : {}),
    query: trimmedQuery.length >= 2 ? trimmedQuery : undefined,
    fromDate: range.from,
    toDate: range.to,
    includeGatewayOrders: true,
  }
}

/**
 * Whether a request has a payment proof to show, as the server answers it (hasProof). Screenshots are stored in the
 * database since 2026-11-04 (proofKey 'inline'), so proofKey alone no longer says: a sentinel ('manual',
 * 'proof-missing', 'welivepay') or a cleared S3 key has no proof unless a screenshot is stored with it.
 */
export function hasDepositProof(request: Pick<DepositRequest, 'hasProof'> | null | undefined): boolean {
  return request?.hasProof === true
}

/**
 * depositRequestProof's answer as an image source: a screenshot (a data:image/ URI) or an http(s) link. Anything
 * else, null included, is no proof to show.
 */
export function depositProofImageSource(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const source = value.trim()
  return /^data:image\//i.test(source) || /^https?:\/\/\S/i.test(source) ? source : null
}

const DEPOSIT_STATUS_LABELS: Readonly<Record<string, string>> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
}

export function depositStatusLabel(status: string): string {
  return DEPOSIT_STATUS_LABELS[status] ?? status
}

/** The queue's status tabs: the statuses the list query takes, Pending (the queue) first, every request last. */
export const DEPOSIT_STATUS_TABS: readonly QueueStatusTab[] = [
  ...(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const).map((value) => ({ value, label: depositStatusLabel(value) })),
  { value: ALL_STATUSES_TAB, label: 'All' },
]

const DEPOSIT_METHOD_LABELS: Readonly<Record<string, string>> = {
  BANK_TRANSFER: 'Bank transfer',
  UPI: 'UPI',
  CRYPTO: `Crypto (${CRYPTO_COIN})`,
}

/** The method as the table and drawer show it, in sentence case; an unknown one as stored, spaced out. */
export function depositMethodLabel(method: string): string {
  return DEPOSIT_METHOD_LABELS[method] ?? method.replace(/_/g, ' ')
}

/** A long transaction hash cut for a table cell: its start and end, which is what an admin compares. */
export function shortTxHash(hash: string): string {
  const value = hash.trim()
  return value.length > 18 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value
}

type CryptoDepositFields = Pick<
  DepositRequest,
  'amount' | 'currency' | 'status' | 'utr' | 'cryptoAmount' | 'cryptoRate' | 'cryptoNetwork' | 'cryptoBonusPercent' | 'cryptoBonusAmount'
>

/** What the drawer shows for a crypto deposit, as text; a missing figure is a dash. */
export interface CryptoDepositSummary {
  /** "108.11 USDT": what the admin looks for on the chain. */
  usdt: string
  network: string
  /** "1 USDT = ₹92.50", the rate quoted when the request was made. */
  rate: string
  /** "5% · ₹500.00 paid on approval"; null when the request carries no bonus. */
  bonus: string | null
  /** The TxID the player pasted, trimmed; null when there is none. */
  txHash: string | null
  /** The TxID on the network's block explorer; null for an unknown network or no TxID. */
  explorerUrl: string | null
}

function bonusState(status: DepositRequest['status']): string {
  if (status === 'APPROVED') return 'credited'
  if (status === 'PENDING') return 'paid on approval'
  return 'not paid'
}

export function cryptoDepositSummary(
  request: CryptoDepositFields,
  formatAmount: (amount: number, currency?: string) => string,
): CryptoDepositSummary {
  const bonusAmount = Number(request.cryptoBonusAmount ?? 0)
  const txHash = request.utr?.trim() || null
  return {
    usdt: request.cryptoAmount != null ? formatUsdt(request.cryptoAmount) : '—',
    network: cryptoNetworkLabel(request.cryptoNetwork),
    rate: request.cryptoRate != null ? `1 ${CRYPTO_COIN} = ${formatAmount(request.cryptoRate, request.currency)}` : '—',
    bonus: bonusAmount > 0
      ? `${request.cryptoBonusPercent ?? 0}% · ${formatAmount(bonusAmount, request.currency)} ${bonusState(request.status)}`
      : null,
    txHash,
    explorerUrl: cryptoExplorerTxUrl(request.cryptoNetwork, txHash),
  }
}

/* ---- the Split queue (owner's pick of 2026-12-17) --------------------------------------------- */

export const DEPOSIT_REJECT_REASONS = ['UTR not found', 'Amount does not match', 'UTR already used', 'Proof unclear'] as const
export const DEPOSIT_APPROVE_REASONS = ['UTR matched', 'Seen in bank statement', 'Amount matches'] as const

/** The queue waits on it: a pending request (a gateway pay-in included, which WeLivePay settles). */
export function isOpenDeposit(request: Pick<DepositRequest, 'status'>): boolean {
  return request.status === 'PENDING'
}

/** The list's second line: "UPI · UTR 4352…", "Bank · UTR …", "USDT · TRC20", "WeLivePay · awaiting payment". */
export function depositMethodLine(request: Pick<DepositRequest, 'method' | 'utr' | 'cryptoNetwork' | 'gateway'>): string {
  if (request.gateway) {
    const provider = request.gateway.provider === 'WELIVEPAY' ? 'WeLivePay' : request.gateway.gatewayName || request.gateway.provider
    return `${provider} · ${gatewayStatusLabel(request.gateway.status).toLowerCase()}`
  }
  if (request.method === 'CRYPTO') return `${CRYPTO_COIN} · ${cryptoNetworkLabel(request.cryptoNetwork)}`
  const name = request.method === 'UPI' ? 'UPI' : request.method === 'BANK_TRANSFER' ? 'Bank' : depositMethodLabel(request.method)
  const utr = request.utr?.trim()
  return utr ? `${name} · UTR ${utr}` : name
}

/** The list's flag: the UTR was used on another deposit. */
export function depositFlags(request: Pick<DepositRequest, 'utrMatches'>): { label: string; warn?: boolean }[] {
  return request.utrMatches?.length ? [{ label: 'UTR used before', warn: true }] : []
}

/** The UTR check under the UTR: the first other deposit that used it, or null when none did. */
export function utrMatchText(matches: readonly DepositUtrMatch[] | undefined): string | null {
  const first = matches?.[0]
  if (!first) return null
  const more = matches.length > 1 ? ` and ${matches.length - 1} more` : ''
  return `on deposit #${first.id} (${depositStatusLabel(first.status).toLowerCase()})${more}.`
}
