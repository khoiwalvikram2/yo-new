import { parseDateFrom, parseDateTo } from '@src/shared/dateUtils.js'
import { QtechReportingError, type QtechReportingClient, type QtechReportingErrorKind } from '@src/services/qtechReportingClient.js'
import {
  clampPageSize,
  httpUrl,
  qtechWindow,
  toQtechPlayerNgr,
  toQtechRoundDetail,
  toQtechRoundsPage,
  toQtechTransactionsPage,
  type QtechPage,
  type QtechPlayerNgr,
  type QtechRound,
  type QtechRoundDetail,
  type QtechTransaction,
  type QtechWindow,
} from '../qtechReportModel.js'
import type { QtechPlayerScope } from '../qtechScope.js'

/**
 * QTech's own record of a player's play, read from QT's reporting API (spec 2026-12-08).
 *
 * Every query does the same three things in the same order: the session may see casino bets, the
 * player is the caller's to see, and only then is QT asked, as that player. A round's details are
 * handed over only when QT itself says the round is that player's.
 *
 * Built over injected dependencies so the order and the scoping are tested without QT or a database.
 */

/** QT's country and language for a player, the same values the launch sends. */
const QTECH_COUNTRY = 'IN'
const QTECH_LANG = 'en_US'
const MAX_CURSOR_LENGTH = 512
const MAX_ROUND_ID_LENGTH = 128

export interface QtechQueryDeps {
  client: QtechReportingClient
  requireAccess: (ctx: any) => void
  resolvePlayer: (ctx: any, playerId: unknown) => Promise<QtechPlayerScope>
  timeZoneOf: (tenant: string) => Promise<string>
  currencyOf: (tenant: string) => Promise<string>
  /** QT game id → the game's name in GW's catalogue. */
  gameNames: (gameIds: string[]) => Promise<Map<string, string>>
  now: () => Date
}

const ADMIN_MESSAGES: Record<QtechReportingErrorKind, string> = {
  not_configured: 'QTech is not configured on this server',
  auth: "QTech refused this server's credentials",
  validation: 'QTech did not accept the request. Check the dates and try again.',
  timeout: 'QTech did not answer in time. Try again.',
  unavailable: 'QTech is not available right now. Try again in a moment.',
}

/** What an admin is told when QT fails. Never QT's own text: that may name hosts or accounts. */
export function qtechAdminMessage(error: QtechReportingError): string {
  return ADMIN_MESSAGES[error.kind] ?? ADMIN_MESSAGES.unavailable
}

/** The history page sends no dates, so its refusal must not tell the admin to check them. */
const HISTORY_PAGE_REFUSED = "QTech did not accept the request for this player's history page. Try again later."

async function askQtech<T>(call: () => Promise<T>, validationMessage?: string): Promise<T> {
  try {
    return await call()
  } catch (err) {
    if (err instanceof QtechReportingError) {
      throw new Error(err.kind === 'validation' && validationMessage ? validationMessage : qtechAdminMessage(err))
    }
    throw err
  }
}

function cursorArg(value: unknown): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || value.length > MAX_CURSOR_LENGTH) throw new Error('Invalid cursor')
  return value
}

function roundIdArg(value: unknown): string {
  const id = typeof value === 'string' ? value.trim() : ''
  if (!id || id.length > MAX_ROUND_ID_LENGTH) throw new Error('Invalid round ID')
  return id
}

type PageArgs = { playerId?: unknown; dateFrom?: string | null; dateTo?: string | null; pageSize?: number | null; cursor?: unknown }

export function createQtechQueryResolvers(deps: QtechQueryDeps) {
  function windowFor(args: PageArgs, timeZone: string): QtechWindow {
    const from = args.dateFrom ? parseDateFrom(String(args.dateFrom), timeZone) : null
    const to = args.dateTo ? parseDateTo(String(args.dateTo), timeZone) : null
    return qtechWindow(from, to, timeZone, deps.now())
  }

  /** Names for the games on a page. A catalogue miss, or a failed lookup, leaves the name empty. */
  async function withGameNames<T extends { gameId: string | null; gameName: string | null }>(items: T[]): Promise<T[]> {
    const ids = [...new Set(items.map((item) => item.gameId).filter((id): id is string => !!id))]
    if (ids.length === 0) return items
    const names = await deps.gameNames(ids).catch(() => new Map<string, string>())
    return items.map((item) => ({ ...item, gameName: (item.gameId && names.get(item.gameId)) || null }))
  }

  /** The shared path of the two paged searches. */
  async function page<T extends { gameId: string | null; gameName: string | null }>(
    args: PageArgs,
    ctx: any,
    search: (query: Parameters<QtechReportingClient['gameRounds']>[0]) => Promise<unknown>,
    shape: (raw: unknown) => QtechPage<T>,
  ): Promise<QtechPage<T>> {
    deps.requireAccess(ctx)
    const cursor = cursorArg(args.cursor)
    const size = clampPageSize(args.pageSize)
    const { userId, tenant } = await deps.resolvePlayer(ctx, args.playerId)
    const timeZone = await deps.timeZoneOf(tenant)
    const window = windowFor(args, timeZone)
    const raw = await askQtech(() => search({ playerId: String(userId), from: window.from, to: window.to, size, cursor, timeZone }))
    const result = shape(raw)
    return { ...result, items: await withGameNames(result.items) }
  }

  return {
    qtechGameRounds: (_: unknown, args: PageArgs, ctx: any): Promise<QtechPage<QtechRound>> =>
      page(args, ctx, (query) => deps.client.gameRounds(query), toQtechRoundsPage),

    qtechGameTransactions: (_: unknown, args: PageArgs, ctx: any): Promise<QtechPage<QtechTransaction>> =>
      page(args, ctx, (query) => deps.client.gameTransactions(query), toQtechTransactionsPage),

    qtechRoundDetail: async (_: unknown, args: { playerId?: unknown; roundId?: unknown }, ctx: any): Promise<QtechRoundDetail | null> => {
      deps.requireAccess(ctx)
      const roundId = roundIdArg(args.roundId)
      const { userId, tenant } = await deps.resolvePlayer(ctx, args.playerId)
      const timeZone = await deps.timeZoneOf(tenant)
      const raw = await askQtech(() => deps.client.gameRoundDetails({ roundId, timeZone }))
      if (raw == null) return null
      const detail = toQtechRoundDetail(raw)
      // QT serves any round of the operator account to any caller of ours. It is handed over only
      // when QT itself names this player on it; anyone else's round reads as "no such round".
      if (detail.playerId !== String(userId)) return null
      const [named] = await withGameNames([detail])
      return named
    },

    qtechPlayerNgr: async (_: unknown, args: PageArgs, ctx: any): Promise<QtechPlayerNgr> => {
      deps.requireAccess(ctx)
      const { userId, tenant } = await deps.resolvePlayer(ctx, args.playerId)
      const timeZone = await deps.timeZoneOf(tenant)
      const window = windowFor(args, timeZone)
      const playerId = String(userId)
      const raw = await askQtech(() => deps.client.ngrPlayer({ playerId, from: window.from, to: window.to, timeZone }))
      return toQtechPlayerNgr(raw, playerId, window)
    },

    qtechPlayerServiceUrl: async (_: unknown, args: { playerId?: unknown }, ctx: any): Promise<{ url: string }> => {
      deps.requireAccess(ctx)
      const { userId, tenant } = await deps.resolvePlayer(ctx, args.playerId)
      const currency = await deps.currencyOf(tenant)
      const url = await askQtech(async () => {
        // No time zone: QT refuses "Asia/Kolkata" here (TIME_ZONE_NOT_SUPPORTED) and the field is optional.
        const answer = await deps.client.playerServiceUrl({ playerId: String(userId), currency, country: QTECH_COUNTRY, lang: QTECH_LANG })
        // The admin opens this in a new tab, so anything but a web address is treated as no answer.
        const link = httpUrl(answer)
        if (!link) throw new QtechReportingError('unavailable', 'QT service-url returned a link that is not http(s)')
        return link
      }, HISTORY_PAGE_REFUSED)
      return { url }
    },
  }
}
