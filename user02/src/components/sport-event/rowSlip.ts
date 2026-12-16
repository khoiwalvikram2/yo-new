import { createContext, type ComponentType } from 'react'
import type { BetSlipData, EventDetails } from './types'

/*
 * Phones (owner 2026-12-16): a picked price opens the bet slip right under its row, not as a bottom sheet. The event
 * page provides the component that draws it (RowBetSlip); the market layouts only say where it goes, so a layout
 * rendered on its own (tests, other pages) draws no slip and never loads the slip's code.
 */
export interface RowSlipProps {
  event?: EventDetails
  marketName: string
  selection: string
}

export const RowSlipContext = createContext<ComponentType<RowSlipProps> | null>(null)

/** A slip a price click opened (cashout slips stay a sheet: they start from the market head, not a row). */
export function isInlineSlip(bet: BetSlipData | null | undefined): boolean {
  return Boolean(bet && bet.inline && !bet.isCashout)
}

/** The inline slip belongs under this market's row of this selection. */
export function isRowSlip(bet: BetSlipData | null | undefined, marketName: string, selection: string): boolean {
  return isInlineSlip(bet) && bet!.market === marketName && bet!.team === selection
}
