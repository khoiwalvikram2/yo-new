import { X } from 'lucide-react'
import { useBetSlip } from '../sports/BetSlipProvider'
import SectionHeader from '../nova/exchange-home/SectionHeader'
import DesktopBetSlipSidebar from './DesktopBetSlipSidebar'
import { useSlipDock } from './useRailLayout'
import type { EventDetails } from './types'

/**
 * The event page's bet slip docked at the top of the side column (Trader Desk, owner 2026-12-05: "slip always open").
 * It is there from 1280px up for a signed-in player: empty until a price is picked, then the selection with odds,
 * stake and Place bet. Nothing outside closes it; the clear button, Cancel or a placed bet empty it again.
 * Below 1280px BetSlipDrawer (801px and up) and the bottom sheet (phones) carry the slip instead, so only one
 * DesktopBetSlipSidebar is ever mounted.
 */
export default function BetSlipDock({ event }: { event: EventDetails }) {
  const { quickBet, closeQuickBet } = useBetSlip()
  const dock = useSlipDock()
  if (!dock) return null
  return (
    <section className="nova-ev-panel nova-slip-dock" aria-labelledby="nova-slip-dock-title">
      <SectionHeader title="Bet slip" titleId="nova-slip-dock-title" count={quickBet ? 1 : undefined}>
        {quickBet && (
          <button type="button" className="nova-slip-dock-clear" aria-label="Clear bet slip" onClick={closeQuickBet}>
            <X aria-hidden="true" />
          </button>
        )}
      </SectionHeader>
      <div className="nova-ev-panel-body nova-slip-dock-body">
        <DesktopBetSlipSidebar event={event} />
      </div>
    </section>
  )
}
