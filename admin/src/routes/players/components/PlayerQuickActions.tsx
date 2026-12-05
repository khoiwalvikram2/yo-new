import { Button } from '@/ui/components/Button'
import type { Player } from '@/shared/types/player'
import type { ChipAccount } from '@/modules/chips'
import { usePlayerActions, type PlayerActionHandlers } from './usePlayerActions'

/** The row menu's actions as buttons, for the details drawer: a phone's card rows have no menu. */
export function PlayerQuickActions({ player, on }: { player: Player & { chips?: ChipAccount | null }; on: PlayerActionHandlers }) {
  const actionsFor = usePlayerActions()
  return <>{actionsFor(player, on).map(item => <Button key={String(item.key)} size="sm" icon={item.icon} disabled={item.disabled} onClick={item.onSelect}>{item.label}</Button>)}</>
}
