import clsx from 'clsx'
import styles from './Money.module.css'

export type MoneyUnits = 'indian' | 'western'
export type MoneyUnit = '' | 'L' | 'Cr' | 'M' | 'B'

export interface FormatMoneyOptions {
  /** Shorten large values to L / Cr (Indian) or M / B (Western). Shortened values always show 2 decimals. */
  short?: boolean
  /** @default 'indian' */
  units?: MoneyUnits
  /** Decimals for values that are not shortened. @default 0 */
  decimals?: number
}

export interface FormattedMoney {
  negative: boolean
  digits: string
  unit: MoneyUnit
}

const DASH = '\u2014'

/** Steps from the largest down; the first one the value reaches is used. */
const STEPS: Record<MoneyUnits, ReadonlyArray<{ unit: MoneyUnit; size: number }>> = {
  indian: [{ unit: 'Cr', size: 1e7 }, { unit: 'L', size: 1e5 }],
  western: [{ unit: 'B', size: 1e9 }, { unit: 'M', size: 1e6 }],
}

function group(integer: string, units: MoneyUnits): string {
  if (units === 'western' || integer.length <= 3) return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const head = integer.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${head},${integer.slice(-3)}`
}

function groupedFixed(abs: number, decimals: number, units: MoneyUnits): string {
  const [integer, fraction] = abs.toFixed(decimals).split('.')
  return fraction ? `${group(integer, units)}.${fraction}` : group(integer, units)
}

/** The rounded value rolls into the next step when it would print as 100.00 of the one below. */
function shorten(abs: number, units: MoneyUnits): { digits: string; unit: MoneyUnit } | null {
  const steps = STEPS[units]
  const at = steps.findIndex(s => abs >= s.size)
  if (at < 0) return null
  let step = steps[at]
  let scaled = Number((abs / step.size).toFixed(2))
  const next = steps[at - 1]
  if (next && scaled * step.size >= next.size) {
    step = next
    scaled = Number((abs / step.size).toFixed(2))
  }
  return { digits: groupedFixed(scaled, 2, units), unit: step.unit }
}

// eslint-disable-next-line react-refresh/only-export-components
export function formatMoney(value: number, opts: FormatMoneyOptions = {}): FormattedMoney {
  if (!Number.isFinite(value)) return { negative: false, digits: DASH, unit: '' }
  const { short = false, units = 'indian', decimals = 0 } = opts
  const abs = Math.abs(value)
  const shortened = short ? shorten(abs, units) : null
  const digits = shortened ? shortened.digits : groupedFixed(abs, decimals, units)
  const isZero = !/[1-9]/.test(digits)
  return { negative: value < 0 && !isZero, digits, unit: shortened ? shortened.unit : '' }
}

export interface MoneyProps {
  value: number
  /** Pages pass the symbol from their currency; the kit does not read it. @default '₹' */
  symbol?: string
  decimals?: number
  /** @default 'indian' */
  units?: MoneyUnits
  short?: boolean
  className?: string
}

/** An amount with tabular figures. The title always holds the full grouped value with the symbol, paise included. */
export function Money({ value, symbol = '₹', decimals = 0, units = 'indian', short = false, className }: MoneyProps) {
  if (!Number.isFinite(value)) return <span className={clsx(styles.money, className)} title={DASH}>{DASH}</span>
  const shown = formatMoney(value, { short, units, decimals })
  // The title is the full value: it keeps the paise even when the visible text rounds them away.
  const paise = Math.round(Math.abs(value) * 100) % 100 !== 0
  const full = formatMoney(value, { units, decimals: Math.max(decimals, paise ? 2 : 0) })
  const sign = (negative: boolean) => (negative ? '−' : '')
  return (
    <span className={clsx(styles.money, className)} title={`${sign(full.negative)}${symbol}${full.digits}`}>
      {sign(shown.negative)}
      <span className={styles.cur}>{symbol}</span>
      {shown.digits}
      {shown.unit && <span className={styles.unit}>{shown.unit}</span>}
    </span>
  )
}
