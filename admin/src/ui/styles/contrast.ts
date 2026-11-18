/** WCAG contrast helpers for the token tests. Colours are [r, g, b, a] with r, g, b in 0..255. */

export function parseColor(value: string): [number, number, number, number] {
  const v = value.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v)
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1]
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1]
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(v)
  if (!fn) throw new Error(`cannot parse colour: ${value}`)
  const parts = fn[1].split(',').map((p) => Number(p.trim()))
  if (parts.length < 3 || parts.some(Number.isNaN)) throw new Error(`cannot parse colour: ${value}`)
  return [parts[0], parts[1], parts[2], parts[3] ?? 1]
}

/** Lay a possibly translucent foreground over an opaque background. */
export function flatten(fg: readonly number[], bg: readonly number[]): [number, number, number] {
  const a = fg[3] ?? 1
  return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)) as [number, number, number]
}

function luminance(c: readonly number[]): number {
  const [r, g, b] = [0, 1, 2].map((i) => {
    const s = c[i] / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: readonly number[], b: readonly number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
