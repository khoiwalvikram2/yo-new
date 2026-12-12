import { gql } from '@apollo/client'
import { startOfDay, endOfDay, addDays, DEFAULT_ADMIN_TZ } from '@/shared/utils/date'
import type { AdminModule } from '@/shared/core/adminModules'
import { modulesOffNow } from '@/shared/core/moduleAccessStore'

export type BetCampaign = {
  id: string
  name: string
  type?: string | null
  distributionType?: string | null
  wageringReq?: number | null
  validTo?: string | null
  validFrom?: string | null
  domain?: string | null
  status?: string | null
  startDate?: string | null
  endDate?: string | null
  amount?: number | null
  percentage?: number | null
  amountType?: string | null
}

export type BetRow = {
  id: string
  product: string
  userId: string
  status: string
  stake: number
  liability?: number | null
  return: number | null
  netAmount: number
  currency: string
  createdAt: string
  settledAt: string | null
  sportId?: string | null
  sportName?: string | null
  leagueId?: string | null
  leagueName?: string | null
  eventId?: string | null
  eventName?: string | null
  marketId?: string | null
  marketName?: string | null
  selectionId?: string | null
  selectionName?: string | null
  odds?: number | null
  oddsSize?: number | null
  side?: string | null
  pl?: number | null
  result?: string | null
  eventResult?: string | null
  ipAddress?: string | null
  deviceInfo?: string | null
  location?: string | null
  country?: string | null
  gameId?: string | null
  gameName?: string | null
  providerId?: string | null
  providerName?: string | null
  providerKey?: string | null
  vendorName?: string | null
  tableId?: string | null
  winAmount?: number | null
  sessionId?: string | null
  gameRoundId?: string | null
  transactionId?: string | null
  matkaId?: string | null
  matkaName?: string | null
  matkaType?: string | null
  bidType?: string | null
  bidNumbers?: string | null
  marketSession?: string | null
  payoutMultiplier?: number | null
  potentialWin?: number | null
  actualWin?: number | null
  payout?: number | null
  walletType?: string | null
  campaign?: BetCampaign | null
}

export type ProductTab = 'sports' | 'casino' | 'matka'
export const PAGE_SIZE_OPTIONS = [20, 50, 100, 200]
export const DEFAULT_PAGE_SIZE = 50
export function resolveDateRange(dateRange: string, dateFrom: string | null, dateTo: string | null): { from?: string; to?: string } {
  if (dateFrom && dateTo) return { from: dateFrom, to: dateTo }
  if (!dateRange || dateRange === 'all_time') return {}
  const now = new Date()
  const tz = DEFAULT_ADMIN_TZ
  if (dateRange === 'today') {
    return { from: startOfDay(now, tz).toISOString(), to: endOfDay(now, tz).toISOString() }
  }
  if (dateRange === 'yesterday') {
    const yesterdayStart = addDays(startOfDay(now, tz), -1)
    return { from: yesterdayStart.toISOString(), to: endOfDay(yesterdayStart, tz).toISOString() }
  }
  const ranges: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 }
  const days = ranges[dateRange]
  if (!days) return {}
  return {
    from: addDays(startOfDay(now, tz), -days).toISOString(),
    to: endOfDay(now, tz).toISOString(),
  }
}

export function playerBetSearch(rows: BetRow[], search: string) {
  if (!search) return rows
  return rows.filter(row => [row.id, row.product, row.eventName, row.marketName, row.selectionName, row.gameName, row.providerName, row.vendorName, row.matkaName, row.bidType, row.campaign?.name].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase()))
}
export function playerBetTotals(rows: BetRow[]) {
  const totalStake = rows.reduce((sum, row) => row.product === 'sports' ? sum + (Number(row.liability) || Number(row.stake) || 0) : sum + (row.stake || 0), 0)
  const totalPL = rows.reduce((sum, row) => {
    if (row.product === 'sports') return sum + (Number(row.pl) || 0)
    if (row.product === 'matka') return ['void', 'cancelled'].includes(String(row.status).toLowerCase()) ? sum : sum + ((Number(row.actualWin) || 0) - (Number(row.stake) || 0))
    return sum + (row.netAmount || 0)
  }, 0)
  return { totalStake, totalPL, currency: rows[0]?.currency || 'INR' }
}
/** The bet list's module-owned columns, as the table and its CSV show them. */
export interface PlayerBetModuleColumns {
  /** The wallet a bet was paid from: only cash is left with bonuses and referrals both off. */
  wallet: boolean
  /** The bonus campaign: bonuses own it. */
  campaign: boolean
}

/** Which module-owned columns survive the modules switched off (owner 2026-12-10). */
export function playerBetModuleColumns(off: readonly AdminModule[] = modulesOffNow()): PlayerBetModuleColumns {
  const bonuses = !off.includes('bonuses')
  return { wallet: bonuses || !off.includes('referrals'), campaign: bonuses }
}

/**
 * The Wallet filter with a wallet whose module is off put back to All Wallet ('') (owner 2026-12-12): chosen before
 * the switch, it would narrow the list to a wallet no longer offered, and show nothing.
 */
export function playerBetWalletOn(walletType: string, off: readonly AdminModule[] = modulesOffNow()): string {
  if (walletType === 'bonus' && off.includes('bonuses')) return ''
  if (walletType === 'referralBonus' && off.includes('referrals')) return ''
  return walletType
}

/** The bets as CSV, with the module columns the table shows. */
export function playerBetsCsv(rows: BetRow[], columns: PlayerBetModuleColumns = playerBetModuleColumns()) {
  const quote = (value: unknown) => {
    const text = String(value ?? '')
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const fields: Array<{ header: string; value: (row: BetRow) => unknown; on?: boolean }> = [
    { header: 'Bet ID', value: row => row.id },
    { header: 'Product', value: row => row.product },
    { header: 'Status', value: row => row.status },
    { header: 'Wallet', value: row => String(row.walletType || 'cash'), on: columns.wallet },
    { header: 'Campaign', value: row => row.campaign?.name || '', on: columns.campaign },
    { header: 'Stake', value: row => row.stake || 0 },
    { header: 'Return', value: row => row.return ?? '' },
    { header: 'Net', value: row => row.netAmount ?? '' },
    { header: 'Currency', value: row => row.currency },
    { header: 'Created', value: row => row.createdAt },
  ]
  const shown = fields.filter(field => field.on !== false)
  const header = shown.map(field => field.header)
  const values = rows.map(row => shown.map(field => field.value(row)))
  return [header, ...values].map(row => row.map(quote).join(',')).join('\n')
}

/**
 * Every product's bet total under the page's filters, in one request (one row per product). A product the whitelabel
 * switched off (owner 2026-12-10) is left out with @include(if: false), so it is never asked for; one static document
 * keeps it checkable by verify:graphql.
 */
export const PLAYER_BET_COUNTS_QUERY = gql`
  query PlayerBetCounts(
    $playerId: ID!
    $withSports: Boolean!
    $withCasino: Boolean!
    $withMatka: Boolean!
    $sports: PlayerBetsFilter
    $casino: PlayerBetsFilter
    $matka: PlayerBetsFilter
  ) {
    sports: playerBets(playerId: $playerId, filter: $sports) @include(if: $withSports) { total }
    casino: playerBets(playerId: $playerId, filter: $casino) @include(if: $withCasino) { total }
    matka: playerBets(playerId: $playerId, filter: $matka) @include(if: $withMatka) { total }
  }
`

/** The variables of PLAYER_BET_COUNTS_QUERY: the products still on are counted under `filterOf`; the rest are skipped. */
export function playerBetCountsVariables<F>(playerId: string, productsOn: readonly ProductTab[], filterOf: (product: ProductTab) => F) {
  const on = (product: ProductTab) => productsOn.includes(product)
  return {
    playerId,
    withSports: on('sports'),
    withCasino: on('casino'),
    withMatka: on('matka'),
    sports: on('sports') ? filterOf('sports') : null,
    casino: on('casino') ? filterOf('casino') : null,
    matka: on('matka') ? filterOf('matka') : null,
  }
}
