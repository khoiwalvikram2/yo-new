/**
 * The value a count shows `elapsed` ms into a `duration` ms count from `from` to `to`, easing out.
 * Progress is held to 0..1, so a late, early or missing frame time never lands outside the two values.
 */
export function countFrame(from: number, to: number, elapsed: number, duration: number): number {
  const k = duration > 0 && elapsed < duration ? Math.max(0, elapsed / duration) : 1
  if (k === 1) return to
  const v = from + (to - from) * (1 - (1 - k) ** 3)
  return Math.min(Math.max(from, to), Math.max(Math.min(from, to), v))
}
