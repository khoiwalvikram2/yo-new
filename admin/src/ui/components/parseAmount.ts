const UNITS: Record<string, number> = {
  k: 1e3, m: 1e6, l: 1e5, lac: 1e5, lakh: 1e5, cr: 1e7, crore: 1e7,
}
// Whole digits (groups after the first have 2 or 3 digits) with an optional fraction, or just a fraction;
// then an optional unit, with or without a space before it.
const AMOUNT = /^(?:(\d+(?:[, ]\d{2,3})*)(\.\d*)?|(\.\d+))\s*(k|m|lakh|lac|l|crore|cr)?$/i
const CURRENCY_SIGN = /^\p{Sc}\s*/u

/**
 * Reads what an admin types into an amount: 5000, 5,000, 1,20,000, 10k, 1.5m, 1.5L, 2cr, with a leading
 * currency sign. `null` means empty; `undefined` means it is not an amount.
 */
export function parseAmount(raw: string): number | null | undefined {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const match = AMOUNT.exec(trimmed.replace(CURRENCY_SIGN, ''))
  if (!match) return undefined
  const [, whole = '', fraction, bareFraction, unit] = match
  const digits = `${whole.replace(/[, ]/g, '') || '0'}${fraction ?? bareFraction ?? ''}`
  const value = Number(digits) * (unit ? UNITS[unit.toLowerCase()] : 1)
  const rounded = Number(value.toFixed(4))
  return Number.isFinite(rounded) && rounded <= Number.MAX_SAFE_INTEGER ? rounded : undefined
}
