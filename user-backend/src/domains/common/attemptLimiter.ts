import { createHash } from 'node:crypto'
import type { OtpPurpose } from '../../repos/otpRepo.js'
import { loginLimitKey, phoneLimitKey } from './authRules.js'

/** The one message every sign-in limit refuses with; the player sites show the server's message as it is. */
export const TOO_MANY_ATTEMPTS_MESSAGE = 'Too many attempts. Please try again later.'

const WINDOW_MS = 15 * 60 * 1000
const OTP_REQUESTS_PER_WINDOW = 5
/** For one phone across every tenant and purpose: the tenant is read from a request header the caller controls. */
const OTP_REQUESTS_PER_PHONE_PER_WINDOW = 10
const OTP_WRONG_CODES_PER_WINDOW = 5
const PASSWORD_ATTEMPTS_PER_WINDOW = 8
/**
 * The most keys one limiter holds. Counts are exact while fewer than half as many keys are attempted in one window;
 * a bigger flood of new keys pushes out the keys not attempted recently, blocked ones included.
 */
const MAX_KEYS = 100_000

export type AttemptLimiter = {
  /** Counts one attempt and returns true; returns false, counting nothing, when `max` are already inside the window. */
  tryConsume(key: string, now: number): boolean
  /** Would tryConsume count this attempt? Counts nothing. */
  canConsume(key: string, now: number): boolean
  /** Forgets the key's attempts. */
  clear(key: string): void
  /** Keys currently held. */
  size(): number
}

/**
 * At most `max` counted attempts per key in any `windowMs` (a sliding window). The caller passes the time in ms.
 * Memory is bounded: a key is dropped within a window of its last attempt leaving the window, and no more than
 * `maxKeys` are held: beyond that, the keys not attempted recently are forgotten.
 *
 * Every method is synchronous, so a check and its count cannot be split by another request.
 */
export function createAttemptLimiter(options: { max: number; windowMs: number; maxKeys: number }): AttemptLimiter {
  const { max, windowMs } = options
  const keysPerGeneration = Math.max(1, Math.floor(options.maxKeys / 2))
  // key -> times of its counted attempts, oldest first. A key attempted since the last rotation is in `recent`;
  // `older` holds the keys from before it and is dropped whole at the next rotation, so no call walks the store.
  let recent = new Map<string, number[]>()
  let older = new Map<string, number[]>()
  let rotatedAt = Number.NEGATIVE_INFINITY

  function rotate(now: number) {
    older = recent
    recent = new Map()
    rotatedAt = now
  }

  function liveTimes(key: string, now: number): number[] {
    return (recent.get(key) ?? older.get(key) ?? []).filter((time) => time > now - windowMs)
  }

  return {
    tryConsume(key, now) {
      // A full window after the last rotation, every attempt in `older` has left the window
      if (now - rotatedAt >= windowMs) rotate(now)
      const times = liveTimes(key, now)
      if (times.length >= max) return false
      times.push(now)
      // Too many keys: forget those not attempted since the last rotation
      if (!recent.has(key) && recent.size >= keysPerGeneration) rotate(now)
      older.delete(key)
      recent.set(key, times)
      return true
    },
    canConsume(key, now) {
      return liveTimes(key, now).length < max
    },
    clear(key) {
      recent.delete(key)
      older.delete(key)
    },
    size: () => recent.size + older.size,
  }
}

/** Hashed, because the parts are user input of any length and a stored key must stay small. */
function keyOf(...parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('base64')
}

function tenantKey(tenant: string | null | undefined): string {
  return (typeof tenant === 'string' ? tenant.trim() : '') || 'default'
}

function otpKey(phone: string, tenant: string, purpose: OtpPurpose): string {
  return keyOf(phoneLimitKey(phone), tenantKey(tenant), purpose)
}

function passwordKey(identifier: string, tenant: string): string {
  return keyOf(loginLimitKey(identifier), tenantKey(tenant))
}

function refuse(): never {
  throw new Error(TOO_MANY_ATTEMPTS_MESSAGE)
}

/** The sign-in limits, with their own counts. Every method that counts takes the current time in ms. */
export function createAuthAttemptLimits() {
  const otpRequests = createAttemptLimiter({ max: OTP_REQUESTS_PER_WINDOW, windowMs: WINDOW_MS, maxKeys: MAX_KEYS })
  const otpRequestsPerPhone = createAttemptLimiter({ max: OTP_REQUESTS_PER_PHONE_PER_WINDOW, windowMs: WINDOW_MS, maxKeys: MAX_KEYS })
  const otpWrongCodes = createAttemptLimiter({ max: OTP_WRONG_CODES_PER_WINDOW, windowMs: WINDOW_MS, maxKeys: MAX_KEYS })
  const passwordAttempts = createAttemptLimiter({ max: PASSWORD_ATTEMPTS_PER_WINDOW, windowMs: WINDOW_MS, maxKeys: MAX_KEYS })

  return {
    /**
     * Call right before an OTP is sent. Throws after 5 sends for the phone, tenant and purpose in 15 minutes, and
     * after 10 for the phone whatever the tenant and purpose (naming a new tenant must not buy a new allowance).
     * Both caps are checked before either counts, so a refused request is counted nowhere.
     */
    countOtpRequest(phone: string, tenant: string, purpose: OtpPurpose, now: number): void {
      const key = otpKey(phone, tenant, purpose)
      const phoneKey = keyOf(phoneLimitKey(phone))
      if (!otpRequests.canConsume(key, now) || !otpRequestsPerPhone.canConsume(phoneKey, now)) refuse()
      otpRequests.tryConsume(key, now)
      otpRequestsPerPhone.tryConsume(phoneKey, now)
    },

    /**
     * Runs `check` (the OTP verification), unless the phone already has 5 wrong codes for the tenant and purpose in
     * 15 minutes: then it throws without running it. A check counts as wrong before it runs, so guesses sent
     * together cannot pass the limit, and a valid result clears the count. Requesting a new OTP does not clear it.
     */
    async checkOtp<T extends { valid: boolean }>(phone: string, tenant: string, purpose: OtpPurpose, now: number, check: () => Promise<T>): Promise<T> {
      const key = otpKey(phone, tenant, purpose)
      if (!otpWrongCodes.tryConsume(key, now)) refuse()
      const result = await check()
      if (result.valid) otpWrongCodes.clear(key)
      return result
    },

    /** Call before an account is looked up. Throws after 8 uncleared attempts for the identifier and tenant in 15 minutes. */
    countPasswordAttempt(identifier: string, tenant: string, now: number): void {
      if (!passwordAttempts.tryConsume(passwordKey(identifier, tenant), now)) refuse()
    },

    /** Call when the password was right. */
    clearPasswordAttempts(identifier: string, tenant: string): void {
      passwordAttempts.clear(passwordKey(identifier, tenant))
    },
  }
}

// Per-process and in-memory: the counts are not shared between server processes and are lost on restart. The
// OTP send caps that must survive both stay on the user_otps row (otpRepo.getOtpSendState).
export const authAttemptLimits = createAuthAttemptLimits()
