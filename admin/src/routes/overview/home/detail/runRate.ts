/** Month to date ÷ days gone × days in the month: arithmetic, not a forecast. No days gone projects 0. */
export function projectMonth(value: number, daysElapsed: number, daysInMonth: number): number {
  return daysElapsed > 0 ? (value / daysElapsed) * daysInMonth : 0
}
