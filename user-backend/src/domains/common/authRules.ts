import { randomInt } from 'node:crypto'

/** A one-time code: four digits, 1000 to 9999 (the player sites have four-digit inputs), from the OS random source. */
export function generateOtpCode(pick: (min: number, max: number) => number = randomInt): string {
  return String(pick(1000, 10000))
}

/** Why an account may not sign in or reset its password, in the words login uses; null when it is active. */
export function inactiveAccountMessage(status: string | null | undefined): string | null {
  if (status === 'active') return null
  if (status === 'suspended') return 'Account is suspended. Please contact support.'
  return 'Account is not active. Please contact support.'
}

/** How password login reads what was typed (already trimmed): 6 to 15 digits with an optional leading + is a phone. */
export function isPhoneIdentifier(identifier: string): boolean {
  return /^\+?[0-9]{6,15}$/.test(identifier)
}

/**
 * One phone number, however it was written, for counting attempts: its digits, without leading zeros or the
 * Indian country code. Every form the OTP and login lookups treat as one number ('9876543210', '+91 98765-43210',
 * '09876543210', '0091…') gets the same key, so writing it another way buys no new allowance.
 */
export function phoneLimitKey(phone: string): string {
  const raw = typeof phone === 'string' ? phone : ''
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '')
  if (!digits) return raw.trim().toLowerCase()
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits
}

/**
 * The account a password login names, for counting attempts, read the way the lookup finds it: a phone by its
 * number, a username ignoring case and surrounding spaces (findUsersByUsername).
 */
export function loginLimitKey(identifier: string): string {
  const typed = typeof identifier === 'string' ? identifier.trim() : ''
  return isPhoneIdentifier(typed) ? phoneLimitKey(typed) : typed.toLowerCase()
}
