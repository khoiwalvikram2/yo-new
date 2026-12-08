import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/ui/components/Button'
import { Tooltip } from '@/ui/components/Tooltip'
import { QtechRoundDrawer } from './QtechRoundDrawer'
import { isQtechBet } from './qtechModel'
import {
  QtechRoundContext,
  useCanViewQtech,
  useOpenQtechRound,
  type OpenQtechRound,
  type QtechRoundTarget,
} from './qtechRoundContext'

/**
 * Owns the one QTech round drawer of a list. Rows only ask it to open a round, so the drawer is not mounted
 * inside a table row (a click inside it would otherwise bubble to the row).
 */
export function QtechRoundHost({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<QtechRoundTarget | null>(null)
  const [open, setOpen] = useState(false)
  const openRound = useCallback<OpenQtechRound>((next) => {
    setTarget(next)
    setOpen(true)
  }, [])
  return (
    <QtechRoundContext.Provider value={openRound}>
      {children}
      {/* The target stays while the drawer closes, so its content does not blank out during the exit. */}
      <QtechRoundDrawer open={open} onOpenChange={setOpen} playerId={target?.playerId ?? null} roundId={target?.roundId ?? null} />
    </QtechRoundContext.Provider>
  )
}

export interface QtechDetailLinkProps {
  playerId: string | null | undefined
  bet: { providerKey?: string | null; gameRoundId?: string | null }
}

/**
 * "QTech Detail" on a casino bet row: only on a QTech bet that has a round id and a player, only for a caller
 * who may read QTech's reports, and only inside a QtechRoundHost.
 */
export function QtechDetailLink({ playerId, bet }: QtechDetailLinkProps) {
  const openRound = useOpenQtechRound()
  const allowed = useCanViewQtech()
  const target = useMemo<QtechRoundTarget | null>(
    () => (playerId && isQtechBet(bet) ? { playerId: String(playerId), roundId: bet.gameRoundId as string } : null),
    [playerId, bet],
  )
  if (!openRound || !allowed || !target) return null
  return (
    <Tooltip content="Open QTech's record of this round">
      <Button variant="link" size="xs" onClick={() => openRound(target)}>
        QTech Detail
      </Button>
    </Tooltip>
  )
}
