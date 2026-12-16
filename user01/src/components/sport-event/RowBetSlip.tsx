import { useBetSlip } from '../sports/BetSlipProvider'
import EnterpriseBetSlip from './EnterpriseBetSlip'
import { useRailLayout } from './useRailLayout'
import { isRowSlip, type RowSlipProps } from './rowSlip'

/**
 * The bet slip under a market row on phones (below 801px; with the rail the slip is a right-hand drawer). It reads
 * the slip from the provider itself, so a stake or price change reaches it even while the memoised layout around it
 * does not re-render.
 */
export default function RowBetSlip({ event, marketName, selection }: RowSlipProps) {
  const { quickBet } = useBetSlip()
  const rail = useRailLayout()
  if (rail || !quickBet || !isRowSlip(quickBet, marketName, selection)) return null
  return <EnterpriseBetSlip bet={quickBet} event={event} variant="inline" />
}
