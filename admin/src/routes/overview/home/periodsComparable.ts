import type { Gaps } from './chartGaps'

/** The same whitelabels, in any order. */
export function sameLeftOut(a: readonly string[] | null | undefined, b: readonly string[] | null | undefined): boolean {
  const one = new Set(a ?? [])
  const other = new Set(b ?? [])
  return one.size === other.size && [...one].every((name) => other.has(name))
}

/**
 * Whether two periods' figures can be compared: they leave out the same whitelabels ("All whitelabels" mode) and
 * neither missed a part. Otherwise a change would partly be what is missing, so the Overview's pills and the
 * Details tab's deltas hide.
 */
export function periodsComparable(current: Gaps | null | undefined, previous: Gaps | null | undefined): boolean {
  return sameLeftOut(current?.leftOut, previous?.leftOut)
    && (current?.unread ?? []).length === 0
    && (previous?.unread ?? []).length === 0
}
