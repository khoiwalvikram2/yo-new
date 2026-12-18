import 'dotenv/config'
import { z, type ZodIssue } from 'zod'
import { otpEnvSchema } from '@shared/validation/env.js'
import { isCryptoAllowedForUser } from '@shared/utils/cryptoDeposit.js'
import { pgaTraceFromEnv } from '@shared/casino/pgaLog.js'

const emptyAsUnset = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value)

const userBackendEnvSchema = otpEnvSchema.extend({
  /** Global request ceiling for this public API (see index.ts). */
  RATE_LIMIT_MAX: z.string().optional(),
  RATE_LIMIT_WINDOW_MS: z.string().optional(),
  /** Fastify proxy trust setting: false/true or comma-separated addresses/CIDRs. */
  TRUST_PROXY: z.string().optional(),
  /** Caps on OTP sends, which bill a real SMS per call. */
  OTP_MAX_PER_PHONE_PER_HOUR: z.string().optional(),
  OTP_MIN_SECONDS_BETWEEN_SENDS: z.string().optional(),
  CASINO_BASE_URL: z.string().url().optional(),
  CASINO_PARTNER_ID: z.string().optional(),
  /** Casino's public key (PEM) for verifying their callback signatures. */
  CASINO_SECRET: z.string().optional(),
  /** Our private key (PEM string) for signing outbound requests and callback responses. Alternative: CASINO_PRIVATE_KEY_PATH. */
  CASINO_PRIVATE_KEY: z.string().optional(),
  /** Path to our private key .pem file (e.g. certs/our_private.pem). Alternative: CASINO_PRIVATE_KEY. */
  CASINO_PRIVATE_KEY_PATH: z.string().optional(),
  CASINO_REDIRECT_URL: z.string().url().optional(),
  /** Optional base URL for user app (e.g. https://app.example.com) used for myReferralLink url. */
  USER_APP_BASE_URL: z.string().url().optional(),
  /** Admin backend base URL for internal API (e.g. signup referral rewards). */
  ADMIN_BASE_URL: z.string().url().optional(),
  /** API key for admin internal routes (e.g. X-Internal-Api-Key). */
  INTERNAL_API_KEY: z.string().optional(),
  /** API key for bet-tool HTTP routes (X-Bet-Tool-Key). When unset, routes return 401. */
  BET_TOOL_API_KEY: z.string().optional(),
  /** GM-Ag Casino: brand ID. */
  GMAG_BRAND_ID: z.union([z.coerce.number(), z.string().transform(Number)]).optional(),
  /** GM-Ag Casino: secret key for MD5 hash. */
  GMAG_SECRET_KEY: z.string().optional(),
  /** GM-Ag Casino: launcher base URL (for game redirect). */
  GMAG_LAUNCHER_URL: z.string().url().optional(),
  /** GM-Ag Casino: game list API base URL. */
  GMAG_GAME_DATA_URL: z.string().url().optional(),
  /** GM-Ag Casino: our callback base URL (for GM-Ag to call /gmag/auth, etc.). */
  GMAG_CALLBACK_ENDPOINT: z.string().url().optional(),
  // QTech values: an empty line in .env counts as unset rather than failing the URL check at boot.
  /** QTech (QT Platform): API base URL for auth/token and launch-url. */
  QT_API_BASE_URL: z.preprocess(emptyAsUnset, z.string().url().optional()),
  /** QTech: operator API username (password grant). */
  QT_USERNAME: z.preprocess(emptyAsUnset, z.string().optional()),
  /** QTech: operator API password (password grant). */
  QT_PASSWORD: z.preprocess(emptyAsUnset, z.string().optional()),
  /** QTech: shared secret QT sends as the Pass-Key header on every wallet callback. */
  QT_PASS_KEY: z.preprocess(emptyAsUnset, z.string().optional()),
  /** QTech: game exit URL override, used only outside production (seeded domains do not resolve locally). */
  QT_REDIRECT_URL: z.preprocess(emptyAsUnset, z.string().url().optional()),
  /**
   * QTech: print every launch, every call to QT and every wallet callback to the terminal ([QT LAUNCH],
   * [QT OUT], [QT IN]). On unless set to 0 / off / false / no. Read by casino/qtechLog.ts.
   */
  QT_LOG: z.preprocess(emptyAsUnset, z.string().optional()),
  // PGA (Power Game Aggregator, seamless wallet). Wallet callbacks are served under /primeclub.
  /** PGA: Operator API base URL, e.g. https://operator.example.com/v1. */
  PGA_API_BASE_URL: z.preprocess(emptyAsUnset, z.string().url().optional()),
  /** PGA: the site (brand) id issued at onboarding. */
  PGA_SITE_ID: z.preprocess(emptyAsUnset, z.string().optional()),
  /** PGA: the site key id (st_...), sent as X-Agg-Key and expected on every wallet callback. */
  PGA_API_KEY: z.preprocess(emptyAsUnset, z.string().optional()),
  /** PGA: the site key secret; signs our calls and verifies PGA's. Never log it. */
  PGA_API_SECRET: z.preprocess(emptyAsUnset, z.string().optional()),
  /** PGA: the player country sent on /launch (ISO 3166-1 alpha-2). Default IN. */
  PGA_COUNTRY: z.preprocess(emptyAsUnset, z.string().regex(/^[A-Za-z]{2}$/).optional()),
  /** PGA: launch language (guide §1.5). Default en. */
  PGA_LANGUAGE: z.preprocess(emptyAsUnset, z.string().optional()),
  /** PGA: "back to lobby" URL override, used only outside production (seeded domains do not resolve locally). */
  PGA_LOBBY_URL: z.preprocess(emptyAsUnset, z.string().url().optional()),
  /** PGA: "true" marks every player as a test player on their first launch (staging only; fixed per player for life). */
  PGA_TEST_PLAYERS: z.preprocess(emptyAsUnset, z.string().optional()),
  /**
   * PGA: print every request and response (our calls to PGA, and its wallet callbacks) to the terminal.
   * On unless set to 0 / off / false / no. The key secret is never printed (shared pgaLog.ts).
   */
  PGA_LOG: z.preprocess(emptyAsUnset, z.string().optional()),
  /**
   * Live TV for the event page, with {eventId} for the event code (owner 2026-12-17), e.g.
   * https://d3.ullu7.com/embed/{eventId}. Set = TV on for every site on this server
   * (app setting liveTvUrl, see domains/userApp/services/liveTvUrl.ts); unset or empty = no TV.
   */
  LIVE_TV_URL: z.preprocess(emptyAsUnset, z.string().url().optional()),
  /** Score Card URL (only served for grandwinn-com tenant). */
  SCORE_CARD_URL: z.string().url().optional(),
  /**
   * Live scorecard provider (JSON, proxied by sportsScorecard; owner 2026-12-17), e.g.
   * https://card.hr08bets.in/ap/getScoreClean (event_id is appended). The provider must whitelist this server's
   * outbound IP. Set = scorecard on for every site on this server (app setting liveScorecardEnabled); unset = off.
   */
  SCORECARD_API_URL: z.preprocess(emptyAsUnset, z.string().url().optional()),
  /**
   * Key for the key-based scorecard API (owner 2026-12-18, gamxstudio), sent as the x-api-key header with
   * SCORECARD_API_URL=http://<host>/api/scorecard/{eventId}. Server only: never sent to a browser or printed.
   */
  SCORECARD_API_KEY: z.preprocess(emptyAsUnset, z.string().optional()),
})

export type UserBackendEnv = z.infer<typeof userBackendEnvSchema>

export function getEnv(): UserBackendEnv {
  const parsed = userBackendEnvSchema.safeParse(process.env)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue: ZodIssue) => `${issue.path.join('.')}: ${issue.message}`)
      .join(', ')
    throw new Error(`Invalid environment: ${issues}`)
  }
  return parsed.data
}

export function getCasinoEnv(): {
  CASINO_BASE_URL: string
  CASINO_PARTNER_ID: string
  CASINO_SECRET: string
  CASINO_REDIRECT_URL: string
} | null {
  const env = getEnv()
  if (
    env.CASINO_BASE_URL &&
    env.CASINO_PARTNER_ID &&
    env.CASINO_SECRET &&
    env.CASINO_REDIRECT_URL
  ) {
    return {
      CASINO_BASE_URL: env.CASINO_BASE_URL,
      CASINO_PARTNER_ID: env.CASINO_PARTNER_ID,
      CASINO_SECRET: env.CASINO_SECRET,
      CASINO_REDIRECT_URL: env.CASINO_REDIRECT_URL,
    }
  }
  return null
}

export function getGmagCasinoEnv(): {
  GMAG_BRAND_ID: number
  GMAG_SECRET_KEY: string
  GMAG_LAUNCHER_URL: string | null
  GMAG_GAME_DATA_URL: string | null
  GMAG_CALLBACK_ENDPOINT: string | null
} | null {
  const env = getEnv()
  if (env.GMAG_BRAND_ID != null && env.GMAG_SECRET_KEY) {
    const result = {
      GMAG_BRAND_ID: Number(env.GMAG_BRAND_ID),
      GMAG_SECRET_KEY: env.GMAG_SECRET_KEY,
      GMAG_LAUNCHER_URL: env.GMAG_LAUNCHER_URL ?? null,
      GMAG_GAME_DATA_URL: env.GMAG_GAME_DATA_URL ?? null,
      GMAG_CALLBACK_ENDPOINT: env.GMAG_CALLBACK_ENDPOINT ?? null,
    }
    return result
  }
  return null
}

export interface QtechCasinoEnv {
  QT_API_BASE_URL: string
  QT_USERNAME: string
  QT_PASSWORD: string
  QT_PASS_KEY: string
  QT_REDIRECT_URL: string | null
}

/** QTech (QT Common Wallet) settings, or null until the four required values are all set. */
export function getQtechCasinoEnv(): QtechCasinoEnv | null {
  const env = getEnv()
  if (env.QT_API_BASE_URL && env.QT_USERNAME && env.QT_PASSWORD && env.QT_PASS_KEY) {
    return {
      QT_API_BASE_URL: env.QT_API_BASE_URL,
      QT_USERNAME: env.QT_USERNAME,
      QT_PASSWORD: env.QT_PASSWORD,
      QT_PASS_KEY: env.QT_PASS_KEY,
      QT_REDIRECT_URL: env.QT_REDIRECT_URL ?? null,
    }
  }
  return null
}

export interface PgaCasinoEnv {
  PGA_API_BASE_URL: string
  PGA_SITE_ID: string
  PGA_API_KEY: string
  PGA_API_SECRET: string
  PGA_COUNTRY: string
  PGA_LANGUAGE: string
  PGA_LOBBY_URL: string | null
  PGA_TEST_PLAYERS: boolean
  /** Trace requests and responses in the terminal (PGA_LOG; on by default). */
  PGA_LOG: boolean
}

/** Whether PGA traffic is traced in the terminal. Works before PGA is configured too (a callback can still arrive). */
export function isPgaLogEnabled(): boolean {
  // Read straight from the environment: this runs on every wallet callback, and getEnv() validates the whole schema.
  return pgaTraceFromEnv(process.env.PGA_LOG, true)
}

/** PGA settings, or null until the four required values are all set. */
export function getPgaCasinoEnv(): PgaCasinoEnv | null {
  const env = getEnv()
  if (env.PGA_API_BASE_URL && env.PGA_SITE_ID && env.PGA_API_KEY && env.PGA_API_SECRET) {
    return {
      PGA_API_BASE_URL: env.PGA_API_BASE_URL,
      PGA_SITE_ID: env.PGA_SITE_ID.trim(),
      PGA_API_KEY: env.PGA_API_KEY.trim(),
      PGA_API_SECRET: env.PGA_API_SECRET.trim(),
      PGA_COUNTRY: (env.PGA_COUNTRY ?? 'IN').toUpperCase(),
      PGA_LANGUAGE: (env.PGA_LANGUAGE ?? 'en').trim().toLowerCase(),
      PGA_LOBBY_URL: env.PGA_LOBBY_URL ?? null,
      PGA_TEST_PLAYERS: (env.PGA_TEST_PLAYERS ?? '').trim().toLowerCase() === 'true',
      PGA_LOG: pgaTraceFromEnv(env.PGA_LOG, true),
    }
  }
  return null
}

export function getWelivepayBaseUrl(): string {
  return process.env.WELIVEPAY_BASE_URL || 'https://welivepay.in'
}

/**
 * TEMP test gate: restrict WeLivePay deposits to specific user IDs.
 * WELIVEPAY_ALLOWED_USER_IDS = comma-separated user IDs (e.g. "60").
 * Unset/empty => no restriction (all users allowed) — that's the production default.
 */
export function isWelivepayAllowedForUser(userId: number | null | undefined): boolean {
  const raw = process.env.WELIVEPAY_ALLOWED_USER_IDS
  if (!raw || !raw.trim()) return true // no restriction
  if (userId == null) return false
  const allowed = raw.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n))
  return allowed.includes(userId)
}

/**
 * TEMP test gate: restrict crypto (USDT) deposits to specific user IDs.
 * CRYPTO_DEPOSIT_ALLOWED_USER_IDS = comma-separated user IDs (e.g. "761").
 * Unset/empty => every player. A list with no valid ID allows nobody (a typo never opens crypto to all).
 */
export function isCryptoDepositAllowedForUser(userId: number | null | undefined): boolean {
  return isCryptoAllowedForUser(process.env.CRYPTO_DEPOSIT_ALLOWED_USER_IDS, userId)
}
