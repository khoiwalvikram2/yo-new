import { randomUUID } from 'crypto'
import { and, eq } from 'drizzle-orm'
import { loadPlayerDomains } from '@shared/access/playerDomains.js'
import { users, whitelabels } from '@shared/db/schema.js'
import { isCreditPlayer } from '@shared/services/credit/isCreditPlayer.js'
import { getQtechCasinoEnv } from '../../config/env.js'
import { getQtechGameLaunchUrl } from '../../config/casino/qtechApiClient.js'
import { qtTrace, qtTraceEnabled, qtTraceId } from '../../config/casino/qtechLog.js'
import { db } from '../../db/client.js'
import { getCasinoBetSettings, getCasinoGameByExternalIdAndProviderKey } from '../../repos/casinoGameRepo.js'
import { createCasinoSession } from '../../repos/casinoSessionRepo.js'
import { QTECH_PROVIDER_KEY } from '../../repos/qtechCasinoRepo.js'
import { getActiveCasinoBonusAwardId } from '../../repos/userAppRepo.js'
import { ensureWallet } from '../../repos/userRepo.js'
import { getWhitelabelCurrency } from '../../shared/whitelabelConfig.js'
import { AgentBettingBlockedError, assertPlayerAgentAllowsBetting } from '../userApp/services/agentBettingGate.js'
import { CasinoGameAccessError, checkCasinoGameAccess } from './casinoGameAccess.js'

const LOG_PREFIX = '[QtechCasinoLaunch]'
const SESSION_TTL_MS = 24 * 60 * 60 * 1000
const UNAVAILABLE_MESSAGE = 'This game is temporarily unavailable. Please try again later.'
const LAUNCH_FAILED_MESSAGE = 'The game could not be started. Please try again.'

/** A refused or failed launch whose message is safe to show to the player. */
export class QtechLaunchError extends Error {
  readonly code = 'QTECH_LAUNCH'
  constructor(message: string) {
    super(message)
    this.name = 'QtechLaunchError'
  }
}

export interface QtechLaunchParams {
  userId: number
  tenant: string
  gameId: string
  displayName?: string
  /** From the x-wallet-type header; undefined when the player sent none. */
  walletType?: 'balance' | 'bonus' | 'referralBonus'
  userAgent?: string
  clientIp?: string
}

export interface QtechLaunchResult {
  redirectUrl: string
}

const MOBILE_UA = /Mobi|Android|iPhone|iPad|iPod|Windows Phone|webOS|BlackBerry|Opera Mini/i

export function qtechDeviceFor(userAgent: string | undefined): 'mobile' | 'desktop' {
  return userAgent != null && MOBILE_UA.test(userAgent) ? 'mobile' : 'desktop'
}

/**
 * Where the game's exit button returns: the whitelabel's own player site (whitelabels.domain, the
 * host user-backend maps requests to the tenant by). QT_REDIRECT_URL overrides it only outside
 * production, where seeded domains do not resolve.
 */
export function qtechReturnUrl(args: { domain: string | null | undefined; redirectOverride?: string | null; nodeEnv?: string }): string | null {
  const override = (args.redirectOverride ?? '').trim()
  if (override && args.nodeEnv !== 'production') return override
  const host = (args.domain ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split('/')[0]
    .replace(/\.$/, '')
  return host ? `https://${host}/` : null
}

/** The wallet a launch plays from. Credit players always play their chips, held in cash. */
export function qtechLaunchWalletType(args: {
  creditPlayer: boolean
  requested: 'balance' | 'bonus' | 'referralBonus' | undefined
  hasActiveCasinoBonus: boolean
  bonusBalance: number
}): 'cash' | 'bonus' | 'referralBonus' {
  if (args.creditPlayer) return 'cash'
  if (args.requested === 'referralBonus') return 'referralBonus'
  if (args.requested === 'bonus') return 'bonus'
  if (args.requested === undefined) return args.hasActiveCasinoBonus && args.bonusBalance > 0 ? 'bonus' : 'cash'
  return 'cash'
}

/** What a launch minted, for the trace line (qtechLog.ts shortens the session). */
interface LaunchOutcome extends QtechLaunchResult {
  session: string
  walletType: string
  currency: string
  device: string
}

/**
 * Open a QTech game: the same account, agent-branch, domain and per-game checks as GMAG, a fresh
 * 24h wallet session (the Wallet-Session QT echoes back on every callback), then QT's launch-url.
 *
 * Trace (QT_LOG, on by default): "[QT LAUNCH] request" with who opened which game, and
 * "[QT LAUNCH] response" with the wallet session minted (shortened, the same form the callbacks
 * print) or why the launch was refused.
 */
export async function getQtechCasinoRedirectUrl(params: QtechLaunchParams): Promise<QtechLaunchResult> {
  const trace = qtTraceEnabled() ? { id: qtTraceId(), started: Date.now() } : null
  if (trace) {
    qtTrace('LAUNCH', 'request', {
      id: trace.id,
      userId: params.userId,
      tenant: params.tenant,
      gameId: params.gameId,
      walletRequested: params.walletType ?? null,
      device: qtechDeviceFor(params.userAgent),
      ip: params.clientIp ?? null,
    })
  }
  try {
    const outcome = await launch(params)
    if (trace) {
      qtTrace('LAUNCH', 'response', {
        id: trace.id,
        ok: true,
        ms: Date.now() - trace.started,
        playerId: String(params.userId),
        session: outcome.session,
        walletType: outcome.walletType,
        currency: outcome.currency,
        device: outcome.device,
        redirectUrl: outcome.redirectUrl,
      })
    }
    return { redirectUrl: outcome.redirectUrl }
  } catch (err) {
    if (trace) {
      qtTrace('LAUNCH', 'response', {
        id: trace.id,
        ok: false,
        ms: Date.now() - trace.started,
        refusedBy: err instanceof Error ? err.name : 'Error',
        message: err instanceof Error ? err.message : String(err),
      })
    }
    if (err instanceof QtechLaunchError || err instanceof AgentBettingBlockedError || err instanceof CasinoGameAccessError) throw err
    console.error(`${LOG_PREFIX} launch failed`, { userId: params.userId, tenant: params.tenant, gameId: params.gameId, error: err instanceof Error ? err.message : String(err) })
    throw new QtechLaunchError(LAUNCH_FAILED_MESSAGE)
  }
}

async function launch(params: QtechLaunchParams): Promise<LaunchOutcome> {
  const env = getQtechCasinoEnv()
  if (!env) {
    console.warn(`${LOG_PREFIX} QTech is not configured`)
    throw new QtechLaunchError(UNAVAILABLE_MESSAGE)
  }

  const [userRow] = await db
    .select({ id: users.id, status: users.status, casinoBetAllowed: users.casinoBetAllowed, playerType: users.playerType })
    .from(users)
    .where(and(eq(users.id, params.userId), eq(users.tenant, params.tenant)))
    .limit(1)
  if (!userRow || userRow.status !== 'active' || !userRow.casinoBetAllowed) {
    throw new QtechLaunchError('User not allowed to play')
  }
  // Agent branch and domains: every stake checks them again; refusing here tells the player why.
  await assertPlayerAgentAllowsBetting(db, { userId: params.userId, tenant: params.tenant }, 'casino')
  const domain = (await loadPlayerDomains(db, params.tenant, params.userId)).casino
  if (!domain.canBet) throw new QtechLaunchError(domain.message || 'Casino betting is unavailable.')

  const game = await getCasinoGameByExternalIdAndProviderKey(params.gameId, QTECH_PROVIDER_KEY, db)
  if (!game) throw new QtechLaunchError('Game not found')
  const settings = await getCasinoBetSettings(params.tenant, game.id, String(params.userId), db)
  const refusal = await checkCasinoGameAccess(db, { tenant: params.tenant, userId: params.userId, gameId: game.id, settings })
  if (refusal) throw new CasinoGameAccessError(refusal.reason, refusal.message)

  const [site] = await db.select({ domain: whitelabels.domain }).from(whitelabels).where(eq(whitelabels.id, params.tenant)).limit(1)
  const returnUrl = qtechReturnUrl({ domain: site?.domain, redirectOverride: env.QT_REDIRECT_URL, nodeEnv: process.env.NODE_ENV })
  if (!returnUrl) {
    console.warn(`${LOG_PREFIX} whitelabel has no domain`, { tenant: params.tenant })
    throw new QtechLaunchError(UNAVAILABLE_MESSAGE)
  }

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

  const token = randomUUID()
  await createCasinoSession(
    {
      token,
      userId: params.userId,
      tenant: params.tenant,
      walletType,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      providerKey: QTECH_PROVIDER_KEY,
    },
    db
  )

  const device = qtechDeviceFor(params.userAgent)
  const redirectUrl = await getQtechGameLaunchUrl({
    gameId: params.gameId,
    playerId: String(params.userId),
    currency,
    country: 'IN',
    lang: 'en_US',
    mode: 'real',
    device,
    returnUrl,
    walletSessionId: token,
    displayName: params.displayName,
    ipAddress: params.clientIp,
    maxWinAmount: settings?.maxWin != null && settings.maxWin > 0 ? settings.maxWin : undefined,
  })
  console.log(`${LOG_PREFIX} launch ok`, { userId: params.userId, gameId: params.gameId, device, walletType, currency })
  return { redirectUrl, session: token, walletType, currency, device }
}
