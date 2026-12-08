/**
 * QTech (QT Platform) reports in the admin: QT's own record of a player's rounds and transactions, read live
 * by admin-backend (spec docs/superpowers/specs/2026-12-08-qtech-admin-bet-details-design.md). This file holds
 * the shapes and the rules; the drawer, the link and the profile tab render them.
 */
import { deriveAgentPermissionsFromDomains } from '@/shared/core/agentDerivedPermissions'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import type { StatusPillTone } from '@/ui/components/StatusPill'

/** casino_api_providers.key of the QTech provider (shared/src/casino/qtechCatalogue.ts). */
export const QTECH_PROVIDER_KEY = 'qtechcasino'

/** Rows per page of the Game Rounds and Transactions tables. */
export const QTECH_PAGE_SIZE = 20

/** Shown when the profile period is "All time": the server then reads its own default window. */
export const QTECH_DEFAULT_WINDOW_NOTE = 'Showing the last 30 days. Choose a period above to read other dates.'

export interface QtechRound {
  roundId: string
  status?: string | null
  gameId?: string | null
  gameName?: string | null
  gameProvider?: string | null
  gameProviderRoundId?: string | null
  gameCategory?: string | null
  gameClientType?: string | null
  device?: string | null
  bonusType?: string | null
  currency?: string | null
  totalBet: number
  totalPayout: number
  net: number
  totalBonusBet: number
  totalJpContribution: number
  totalJpPayout: number
  initiated?: string | null
  completed?: string | null
}

export interface QtechRoundTransaction {
  id: string
  type?: string | null
  amount: number
  betId?: string | null
  status?: string | null
  created?: string | null
  jpContribution: number
  jpPayout: number
}

export interface QtechRoundDetail extends QtechRound {
  playerId?: string | null
  operatorId?: string | null
  gameClientRoundId?: string | null
  tableId?: string | null
  gameResultUrl?: string | null
  gameResultJsonUrl?: string | null
  transactions: QtechRoundTransaction[]
}

export interface QtechTransaction {
  id: string
  type?: string | null
  amount: number
  balance?: number | null
  currency?: string | null
  created?: string | null
  roundId?: string | null
  gameId?: string | null
  gameName?: string | null
  gameProvider?: string | null
  gameCategory?: string | null
  gameClientType?: string | null
  device?: string | null
  betId?: string | null
  tableId?: string | null
  jpContribution: number
  jpPayout: number
}

export interface QtechPage<T> {
  items: T[]
  totalCount: number
  nextCursor?: string | null
}

export interface QtechPlayerNgr {
  playerId: string
  hasActivity: boolean
  totalGames: number
  totalRounds: number
  totalBet: number
  totalPayout: number
  totalNgr: number
  currency?: string | null
  from: string
  to: string
}

export type FormatAmount = (amount: number, currency?: string) => string

/** A casino bet whose round QT holds: placed with the QTech provider, and it has a round id. */
export function isQtechBet(row: { providerKey?: string | null; gameRoundId?: string | null }): boolean {
  return row.providerKey === QTECH_PROVIDER_KEY && Boolean(row.gameRoundId?.trim())
}

type Permissions = Parameters<typeof hasPermissionWithNested>[0]

/**
 * The same gate as the server (casino.bets:view): an admin by its permissions, an agent by having casino among
 * its allowed domains. The server still decides; this only hides what would be refused.
 */
export function canViewQtech(input: {
  isAgent: boolean
  agentAllowedDomains?: string[] | null
  permissions?: Permissions
}): boolean {
  const effective = input.isAgent ? deriveAgentPermissionsFromDomains(input.agentAllowedDomains) : input.permissions
  return hasPermissionWithNested(effective, 'casino.bets', 'view')
}

const DASH = '—'

const words = (value: string) =>
  value
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')

/** QT's codes as words: FREE_SPIN → "Free Spin", CASINO/SLOT/5REEL → "Casino / Slot / 5reel". */
export function qtechLabel(value: string | null | undefined): string {
  const text = value?.trim()
  if (!text) return DASH
  return text.split('/').map(words).filter(Boolean).join(' / ') || DASH
}

const STATUS_TONES: Record<string, StatusPillTone> = {
  COMPLETED: 'ok',
  PENDING: 'warn',
  FAILED: 'neg',
  CANCELLED: 'neg',
}

export function qtechStatusLabel(status: string | null | undefined): string {
  return status?.trim() ? qtechLabel(status) : 'Unknown'
}

export function qtechStatusTone(status: string | null | undefined): StatusPillTone {
  const key = status?.trim().toUpperCase()
  if (!key) return 'muted'
  return STATUS_TONES[key] ?? 'neutral'
}

export type QtechMoneyTone = 'pos' | 'neg' | 'flat'

/** The player's side of a figure: won, lost or level. */
export function qtechMoneyTone(amount: number): QtechMoneyTone {
  return amount > 0 ? 'pos' : amount < 0 ? 'neg' : 'flat'
}

/** A result with its sign in front: "+INR 12.50", "-INR 40.00", "INR 0.00". */
export function qtechSignedAmount(amount: number, currency: string | null | undefined, format: FormatAmount): string {
  const text = format(Math.abs(amount), currency || undefined)
  return amount > 0 ? `+${text}` : amount < 0 ? `-${text}` : text
}

/** −1 for money leaving the player's wallet, +1 for money coming back, 0 for a type this page does not know. */
export function qtechTransactionSign(type: string | null | undefined): -1 | 0 | 1 {
  const key = type?.trim().toUpperCase()
  if (key === 'BET') return -1
  if (key === 'PAYOUT' || key === 'ROLLBACK') return 1
  return 0
}

/** A jackpot contribution or payout; most rounds have none, and a dash reads better than a column of zeros. */
export function qtechJackpot(amount: number, currency: string | null | undefined, format: FormatAmount): string {
  return amount ? format(amount, currency || undefined) : DASH
}

/** A link from QT is opened only when it is a web address (never javascript:, data: and the like). */
export function isWebUrl(value: string | null | undefined): boolean {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

/** "1 round", "45 rounds", "3 transactions". */
export function qtechCountLabel(count: number, noun: string): string {
  return `${count.toLocaleString()} ${noun}${count === 1 ? '' : 's'}`
}

export interface QtechPeriod {
  dateFrom: string | null
  dateTo: string | null
  /** No period was chosen, so the server reads its default window (QTECH_DEFAULT_WINDOW_NOTE). */
  defaulted: boolean
}

/** The profile period (already resolved to its two ends) as the query variables. */
export function qtechPeriod(range: { from?: string; to?: string }): QtechPeriod {
  const dateFrom = range.from ?? null
  const dateTo = range.to ?? null
  return { dateFrom, dateTo, defaulted: dateFrom === null && dateTo === null }
}

export interface QtechFailure {
  message: string
  /** This server has no QT keys: a set-up matter, shown as a notice instead of an error. */
  notConfigured: boolean
  /** Whether asking again can help. */
  retry: boolean
}

const NOT_CONFIGURED = /not configured/i
const REFUSED = /^(forbidden|unauthorized)$/i

/** What a failed QTech read says to the admin. The server already words QT's failures for people. */
export function qtechFailure(error: { message?: string } | null | undefined): QtechFailure {
  const raw = error?.message?.trim() ?? ''
  if (REFUSED.test(raw)) return { message: 'You do not have access to QTech reports.', notConfigured: false, retry: false }
  const notConfigured = NOT_CONFIGURED.test(raw)
  return { message: raw || 'QTech data could not be loaded.', notConfigured, retry: !notConfigured }
}
