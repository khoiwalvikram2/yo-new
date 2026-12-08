import { DateTime } from 'luxon'

/**
 * QT's reporting JSON (QT Common Wallet manual v2.50, 8.4–8.7) as the shapes the admin reads.
 * Pure: no database, no network. Field names on the QT side are the manual's, nothing guessed.
 */

export const QTECH_DEFAULT_PAGE_SIZE = 20
export const QTECH_MAX_PAGE_SIZE = 100
/** QT needs a window; with no dates chosen the reports cover this many days, ending now. */
export const QTECH_DEFAULT_WINDOW_DAYS = 30

export interface QtechRound {
  roundId: string
  status: string | null
  gameId: string | null
  /** From GW's catalogue, filled in by the resolver. QT sends the id only. */
  gameName: string | null
  gameProvider: string | null
  gameProviderRoundId: string | null
  gameCategory: string | null
  gameClientType: string | null
  device: string | null
  bonusType: string | null
  currency: string | null
  totalBet: number
  totalPayout: number
  /** The player's result for the round: payout less bet. */
  net: number
  totalBonusBet: number
  totalJpContribution: number
  totalJpPayout: number
  initiated: string | null
  completed: string | null
}

export interface QtechRoundTransaction {
  id: string
  type: string | null
  amount: number
  betId: string | null
  status: string | null
  created: string | null
  jpContribution: number
  jpPayout: number
}

export interface QtechRoundDetail extends QtechRound {
  playerId: string | null
  operatorId: string | null
  gameClientRoundId: string | null
  tableId: string | null
  gameResultUrl: string | null
  gameResultJsonUrl: string | null
  transactions: QtechRoundTransaction[]
}

export interface QtechTransaction {
  id: string
  type: string | null
  amount: number
  balance: number | null
  currency: string | null
  created: string | null
  roundId: string | null
  gameId: string | null
  gameName: string | null
  gameProvider: string | null
  gameCategory: string | null
  gameClientType: string | null
  device: string | null
  betId: string | null
  tableId: string | null
  jpContribution: number
  jpPayout: number
}

export interface QtechPage<T> {
  items: T[]
  totalCount: number
  nextCursor: string | null
}

export interface QtechPlayerNgr {
  playerId: string
  hasActivity: boolean
  totalGames: number
  totalRounds: number
  totalBet: number
  totalPayout: number
  totalNgr: number
  currency: string | null
  from: string
  to: string
}

export interface QtechWindow {
  /** "YYYY-MM-DDThh:mm:ss" in the whitelabel's zone, as QT reads them with the Time-Zone header. */
  from: string
  to: string
  fromInstant: string
  toInstant: string
}

type Json = Record<string, unknown>

const obj = (value: unknown): Json => (value != null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

function text(value: unknown): string | null {
  if (value == null) return null
  const s = String(value).trim()
  return s ? s : null
}

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function numOrNull(value: unknown): number | null {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

const money = (n: number): number => Math.round(n * 100) / 100

/** Only a link that opens a web page is passed on: the admin renders these as anchors and opens them. */
export function httpUrl(value: unknown): string | null {
  const s = text(value)
  if (!s) return null
  try {
    const url = new URL(s)
    return (url.protocol === 'https:' || url.protocol === 'http:') && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname) ? s : null
  } catch {
    return null
  }
}

/** "2016-01-04T17:57:32.929+08:00[Asia/Shanghai]" → "2016-01-04T09:57:32.929Z". */
export function parseQtDate(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const stamp = value.replace(/\[[^\]]*\]\s*$/, '').trim()
  if (!stamp) return null
  const time = Date.parse(stamp)
  return Number.isFinite(time) ? new Date(time).toISOString() : null
}

/** The cursor of the `rel: "next"` link; null on the last page (QT then sends no link). */
export function nextCursor(links: unknown): string | null {
  for (const link of list(links)) {
    const { rel, href } = obj(link)
    if (rel !== 'next' || typeof href !== 'string') continue
    const query = href.includes('?') ? href.slice(href.indexOf('?') + 1) : ''
    return text(new URLSearchParams(query).get('cursor'))
  }
  return null
}

export function toQtechRound(raw: unknown): QtechRound {
  const r = obj(raw)
  const totalBet = num(r.totalBet)
  const totalPayout = num(r.totalPayout)
  return {
    roundId: text(r.id) ?? '',
    status: text(r.status),
    gameId: text(r.gameId),
    gameName: null,
    gameProvider: text(r.gameProvider),
    gameProviderRoundId: text(r.gameProviderRoundId),
    gameCategory: text(r.gameCategory),
    gameClientType: text(r.gameClientType),
    device: text(r.device),
    bonusType: text(r.bonusType),
    currency: text(r.currency),
    totalBet,
    totalPayout,
    net: money(totalPayout - totalBet),
    totalBonusBet: num(r.totalBonusBet),
    totalJpContribution: num(r.totalJpContribution),
    totalJpPayout: num(r.totalJpPayout),
    initiated: parseQtDate(r.initiated),
    completed: parseQtDate(r.completed),
  }
}

function toPage<T>(raw: unknown, item: (value: unknown) => T): QtechPage<T> {
  const r = obj(raw)
  const items = list(r.items).map(item)
  return { items, totalCount: Math.max(num(r.totalCount), items.length), nextCursor: nextCursor(r.links) }
}

export function toQtechRoundsPage(raw: unknown): QtechPage<QtechRound> {
  return toPage(raw, toQtechRound)
}

export function toQtechRoundDetail(raw: unknown): QtechRoundDetail {
  const r = obj(raw)
  return {
    ...toQtechRound(r),
    playerId: text(r.playerId),
    operatorId: text(r.operatorId),
    gameClientRoundId: text(r.gameClientRoundId),
    tableId: text(r.tableId),
    gameResultUrl: httpUrl(r.gameResultUrl),
    gameResultJsonUrl: httpUrl(r.gameResult),
    transactions: list(r.gameTransactions).map((value) => {
      const tx = obj(value)
      return {
        id: text(tx.id) ?? '',
        type: text(tx.type),
        amount: num(tx.amount),
        betId: text(tx.betId),
        status: text(tx.status),
        created: parseQtDate(tx.created),
        jpContribution: num(tx.jpContribution),
        jpPayout: num(tx.jpPayout),
      }
    }),
  }
}

export function toQtechTransaction(raw: unknown): QtechTransaction {
  const r = obj(raw)
  return {
    id: text(r.id) ?? '',
    type: text(r.type),
    amount: num(r.amount),
    balance: numOrNull(r.balance),
    currency: text(r.currency),
    created: parseQtDate(r.created),
    roundId: text(r.playerGameRoundId),
    gameId: text(r.gameId),
    gameName: null,
    gameProvider: text(r.gameProvider),
    gameCategory: text(r.gameCategory),
    gameClientType: text(r.gameClientType),
    device: text(r.playerDevice),
    betId: text(r.betId),
    tableId: text(r.tableId),
    jpContribution: num(r.jpContribution),
    jpPayout: num(r.jpPayout),
  }
}

export function toQtechTransactionsPage(raw: unknown): QtechPage<QtechTransaction> {
  return toPage(raw, toQtechTransaction)
}

/**
 * One player's NGR. The report lists players, so the row is matched on the exact `playerId`; a
 * player with no row did not play in the window. Another player's row is never a fallback.
 */
export function toQtechPlayerNgr(raw: unknown, playerId: string, window: Pick<QtechWindow, 'fromInstant' | 'toInstant'>): QtechPlayerNgr {
  const row = list(obj(raw).items).map(obj).find((item) => text(item.playerId) === playerId)
  return {
    playerId,
    hasActivity: row != null,
    totalGames: num(row?.totalGames),
    totalRounds: num(row?.totalRounds),
    totalBet: num(row?.totalBet),
    totalPayout: num(row?.totalPayout),
    totalNgr: num(row?.totalNGR),
    currency: row ? text(row.currency) : null,
    from: window.fromInstant,
    to: window.toInstant,
  }
}

/**
 * The search window QT is asked for. `from` / `to` are instants already resolved in the whitelabel's
 * zone (parseDateFrom / parseDateTo); a missing end is filled from the other, or from now.
 */
export function qtechWindow(from: Date | null | undefined, to: Date | null | undefined, timeZone: string, now: Date = new Date()): QtechWindow {
  const end = to ?? now
  const start = from ?? DateTime.fromJSDate(end, { zone: timeZone }).minus({ days: QTECH_DEFAULT_WINDOW_DAYS }).toJSDate()
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) throw new Error('Invalid date range')
  if (start.getTime() > end.getTime()) throw new Error('Invalid date range: the start is after the end')
  const local = (date: Date) => DateTime.fromJSDate(date, { zone: timeZone }).toFormat("yyyy-MM-dd'T'HH:mm:ss")
  return { from: local(start), to: local(end), fromInstant: start.toISOString(), toInstant: end.toISOString() }
}

export function clampPageSize(value: unknown): number {
  const n = Number(value)
  if (value == null || !Number.isFinite(n)) return QTECH_DEFAULT_PAGE_SIZE
  return Math.min(Math.max(Math.trunc(n), 1), QTECH_MAX_PAGE_SIZE)
}
