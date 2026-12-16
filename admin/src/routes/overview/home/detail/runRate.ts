export interface RunRateInput { value: number; previous: number; daysElapsed: number; daysInMonth: number }

/** Month to date ÷ days gone × days in the month, and the change against last month to the same day. Arithmetic, not a forecast. */
export function runRate({ value, previous, daysElapsed, daysInMonth }: RunRateInput) {
  const perDay = daysElapsed > 0 ? value / daysElapsed : 0
  const pct = previous === 0 ? null : ((value - previous) / Math.abs(previous)) * 100
  return { perDay, projected: perDay * daysInMonth, pct, previous, value }
}
