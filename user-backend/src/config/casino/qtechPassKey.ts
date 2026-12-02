import { createHash, timingSafeEqual } from 'crypto'

/**
 * Compare the Pass-Key header QT sends on every wallet callback with QT_PASS_KEY.
 *
 * Both sides are hashed first so the comparison takes the same time whatever their lengths, and
 * then compared with crypto.timingSafeEqual. A missing header or an empty secret never matches.
 */
export function verifyQtechPassKey(received: unknown, expected: string | null | undefined): boolean {
  if (typeof received !== 'string' || received.length === 0) return false
  if (typeof expected !== 'string' || expected.length === 0) return false
  const a = createHash('sha256').update(received, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(a, b)
}
