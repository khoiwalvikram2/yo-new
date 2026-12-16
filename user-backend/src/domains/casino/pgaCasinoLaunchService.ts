import { randomUUID } from 'crypto'
import { and, eq } from 'drizzle-orm'
import { loadPlayerDomains } from '@shared/access/playerDomains.js'
import { users, whitelabels } from '@shared/db/schema.js'
import { pgaPost } from '@shared/casino/pgaApi.js'
import { pgaGameCodeFromExternalId } from '@shared/casino/pgaCatalogue.js'
import { isCreditPlayer } from '@shared/services/credit/isCreditPlayer.js'
import { getPgaCasinoEnv } from '../../config/env.js'
import { db } from '../../db/client.js'
import { getCasinoBetSettings, getCasinoGameByExternalIdAndProviderKey } from '../../repos/casinoGameRepo.js'
import { PGA_PROVIDER_KEY, attachPgaSessionId, createPgaSession } from '../../repos/pgaCasinoRepo.js'
import { getActiveCasinoBonusAwardId } from '../../repos/userAppRepo.js'
import { ensureWallet } from '../../repos/userRepo.js'
import { getWhitelabelCurrency } from '../../shared/whitelabelConfig.js'
import { AgentBettingBlockedError, assertPlayerAgentAllowsBetting } from '../userApp/services/agentBettingGate.js'
import { CasinoGameAccessError, checkCasinoGameAccess } from './casinoGameAccess.js'
import { pgaApiConfig, unblockPgaPlayer } from './pgaPlayerSync.js'
import { qtechDeviceFor, qtechLaunchWalletType, qtechReturnUrl } from './qtechCasinoLaunchService.js'

/**
 * Open a PGA game (Operator API v1, guide §3.1 /launch): the same account, agent-branch, domain
 * and per-game checks as GMAG and QTech, a pga_sessions row written BEFORE the call (PGA calls our
 * /balance while /launch is still in flight, before we know its sessionId), then /launch.
 *
 * What we send PGA about the player is non-PII by design (§3.1): playerId is users.id, and the
 * display name is the username only when it is not a phone number or an email address.
 */

const LOG_PREFIX = '[PgaCasinoLaunch]'
/** PGA itself calls our /balance during /launch, and providers can be slow to open a session. */
const LAUNCH_TIMEOUT_MS = 20_000
const UNAVAILABLE_MESSAGE = 'This game is temporarily unavailable. Please try again later.'
const LAUNCH_FAILED_MESSAGE = 'The game could not be started. Please try again.'

/** A refused or failed launch whose message is safe to show to the player. */
export class PgaLaunchError extends Error {
  readonly code = 'PGA_LAUNCH'
  constructor(message: string) {
    super(message)
    this.name = 'PgaLaunchError'
  }
}

export interface PgaLaunchParams {
  userId: number
  tenant: string
  /** Our casino_games.external_id ('pga_<gameCode>'). */
  gameId: string
  /** The player's username; sent only when it carries no personal data. */
  username?: string | null
  /** From the x-wallet-type header; undefined when the player sent none. */
  walletType?: 'balance' | 'bonus' | 'referralBonus'
  userAgent?: string
  clientIp?: string
}

export interface PgaLaunchResult {
  redirectUrl: string
}

export { pgaApiConfig }

/** §3.1 displayName must not be PII: a username that is a phone number or an email is not sent. */
export function pgaDisplayName(username: string | null | undefined): string | undefined {
  const name = (username ?? '').trim()
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(name)) return undefined
  if (/\d{6,}/.test(name)) return undefined
  return name
}

/** A public IPv4 / IPv6 address for playerIp (some providers require it); anything else is left out. */
export function pgaPlayerIp(raw: string | null | undefined): string | undefined {
  const ip = (raw ?? '').split(',')[0]?.trim().replace(/^::ffff:/i, '') ?? ''
  if (!ip) return undefined
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const [a, b] = ip.split('.').map(Number) as [number, number]
    if (!ip.split('.').every((p) => Number(p) <= 255)) return undefined
    const privateOrLocal = a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
    return privateOrLocal ? undefined : ip
  }
  if (/^[0-9a-f:]+$/i.test(ip) && ip.includes(':')) {
    const lower = ip.toLowerCase()
    const privateOrLocal = lower === '::1' || lower === '::' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)
    return privateOrLocal ? undefined : ip
  }
  return undefined
}

/** §3.1 / §8 launch error codes -> a player-safe message. */
export function pgaLaunchErrorMessage(code: string): string {
  switch (code) {
    case 'GAME_NOT_FOUND':
      return 'Game not found'
    case 'GAME_NOT_RELEASED':
      return 'This game is not released yet.'
    case 'MAINTENANCE':
      return 'This game is under maintenance. Please try again later.'
    case 'PLAYER_BLOCKED':
      return 'Your account cannot open this game. Please contact support.'
    case 'OPERATOR_API_ERROR':
    case 'RATE_LIMITED':
    case 'PROVIDER_ERROR':
      return LAUNCH_FAILED_MESSAGE
    default:
      return UNAVAILABLE_MESSAGE
  }
}

export async function getPgaCasinoRedirectUrl(params: PgaLaunchParams): Promise<PgaLaunchResult> {
  try {
    return await launch(params)
  } catch (err) {
    if (err instanceof PgaLaunchError || err instanceof AgentBettingBlockedError || err instanceof CasinoGameAccessError) throw err
    console.error(`${LOG_PREFIX} launch failed`, { userId: params.userId, tenant: params.tenant, gameId: params.gameId, error: err instanceof Error ? err.message : String(err) })
    throw new PgaLaunchError(LAUNCH_FAILED_MESSAGE)
  }
}

async function launch(params: PgaLaunchParams): Promise<PgaLaunchResult> {
  const env = getPgaCasinoEnv()
  if (!env) {
    console.warn(`${LOG_PREFIX} PGA is not configured`)
    throw new PgaLaunchError(UNAVAILABLE_MESSAGE)
  }

  const [userRow] = await db
    .select({ id: users.id, status: users.status, casinoBetAllowed: users.casinoBetAllowed, playerType: users.playerType })
    .from(users)
    .where(and(eq(users.id, params.userId), eq(users.tenant, params.tenant)))
    .limit(1)
  if (!userRow || userRow.status !== 'active' || !userRow.casinoBetAllowed) {
    throw new PgaLaunchError('User not allowed to play')
  }
  // Agent branch and domains: every stake checks them again; refusing here tells the player why.
  await assertPlayerAgentAllowsBetting(db, { userId: params.userId, tenant: params.tenant }, 'casino')
  const domain = (await loadPlayerDomains(db, params.tenant, params.userId)).casino
  if (!domain.canBet) throw new PgaLaunchError(domain.message || 'Casino betting is unavailable.')

  const game = await getCasinoGameByExternalIdAndProviderKey(params.gameId, PGA_PROVIDER_KEY, db)
  const gameCode = game ? pgaGameCodeFromExternalId(game.externalId) : null
  if (!game || !gameCode) throw new PgaLaunchError('Game not found')
  const settings = await getCasinoBetSettings(params.tenant, game.id, String(params.userId), db)
  const refusal = await checkCasinoGameAccess(db, { tenant: params.tenant, userId: params.userId, gameId: game.id, settings })
  if (refusal) throw new CasinoGameAccessError(refusal.reason, refusal.message)

  const [site] = await db.select({ domain: whitelabels.domain }).from(whitelabels).where(eq(whitelabels.id, params.tenant)).limit(1)
  const lobbyUrl = qtechReturnUrl({ domain: site?.domain, redirectOverride: env.PGA_LOBBY_URL, nodeEnv: process.env.NODE_ENV })

  const currency = await getWhitelabelCurrency(params.tenant)
  const wallet = await ensureWallet(params.userId, params.tenant, currency)
  const creditPlayer = isCreditPlayer(userRow.playerType)
  const walletType = qtechLaunchWalletType({
    creditPlayer,
    requested: params.walletType,
    hasActiveCasinoBonus: !creditPlayer && params.walletType === undefined
      ? (await getActiveCasinoBonusAwardId(params.userId, params.tenant)) != null
      : false,
    bonusBalance: Number(wallet.bonus ?? 0),
  })

  const launchRef = randomUUID()
  await createPgaSession({ tenant: params.tenant, userId: params.userId, launchRef, walletType, gameId: game.id, gameCode }, db)

  const device = qtechDeviceFor(params.userAgent)
  const body: Record<string, unknown> = {
    playerId: String(params.userId),
    currency,
    gameCode,
    language: env.PGA_LANGUAGE,
    country: env.PGA_COUNTRY,
    device,
    demo: false,
  }
  const playerIp = pgaPlayerIp(params.clientIp)
  if (playerIp) body.playerIp = playerIp
  if (lobbyUrl) body.lobbyUrl = lobbyUrl
  const displayName = pgaDisplayName(params.username)
  if (displayName) body.displayName = displayName
  // §3.1: isTest is read on the player's first launch only and fixed for life. Staging only.
  if (env.PGA_TEST_PLAYERS) body.isTest = true

  const config = pgaApiConfig(env)
  let result = await pgaPost(config, 'launch', body, { timeoutMs: LAUNCH_TIMEOUT_MS })
  if (result.kind === 'answer' && result.body.code === 'PLAYER_BLOCKED') {
    // GW blocked this player at PGA when it refused one of their stakes (pgaPlayerSync), and every
    // GW gate above now lets them play: restore them at PGA (§3.9 ACTIVE) and try once more, on the
    // same launch row.
    const restored = await unblockPgaPlayer(params.userId)
    if (restored?.outcome === 'done') result = await pgaPost(config, 'launch', body, { timeoutMs: LAUNCH_TIMEOUT_MS })
  }
  if (result.kind === 'failure') {
    console.error(`${LOG_PREFIX} /launch failed`, { userId: params.userId, gameCode, status: result.status, error: result.error })
    throw new PgaLaunchError(LAUNCH_FAILED_MESSAGE)
  }
  const answer = result.body
  if (answer.code !== 'OK') {
    console.warn(`${LOG_PREFIX} /launch refused`, {
      userId: params.userId,
      gameCode,
      code: answer.code,
      message: typeof answer.message === 'string' ? answer.message.slice(0, 300) : undefined,
      traceId: answer.traceId,
      ip: answer.ip,
    })
    throw new PgaLaunchError(pgaLaunchErrorMessage(answer.code))
  }
  const gameUrl = typeof answer.gameUrl === 'string' ? answer.gameUrl.trim() : ''
  const sessionId = typeof answer.sessionId === 'string' ? answer.sessionId.trim() : ''
  if (answer.launchType !== 'url' || !/^https?:\/\//i.test(gameUrl)) {
    // 'sdk' launches need a client-side SDK the player sites do not have.
    console.error(`${LOG_PREFIX} /launch answered a launch we cannot open`, { userId: params.userId, gameCode, launchType: answer.launchType, traceId: answer.traceId })
    throw new PgaLaunchError(UNAVAILABLE_MESSAGE)
  }
  if (sessionId) await attachPgaSessionId(launchRef, sessionId.slice(0, 128), db)
  console.log(`${LOG_PREFIX} launch ok`, { userId: params.userId, gameCode, device, walletType, currency, sessionId })
  return { redirectUrl: gameUrl }
}
