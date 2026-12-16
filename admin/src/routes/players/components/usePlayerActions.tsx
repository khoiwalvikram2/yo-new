import { IconArrowDown, IconArrowUp, IconCoins, IconEdit, IconEye, IconGift, IconWallet } from '@tabler/icons-react'
import { useAuthStore } from '@/shared/core/authStore'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { isDirectParent, useChipActor, type ChipAccount } from '@/modules/chips'
import type { MenuItemSpec } from '@/ui/components/Menu'
import { strokeFor } from '@/ui/components/icons'
import type { Player } from '@/shared/types/player'
import { playerActions, playerListModuleView } from '../playersSearchModel'

export type ChipDialog = 'deposit' | 'withdraw'

/** What the actions open: the profile, and the page's dialogs. */
export interface PlayerActionHandlers {
  view: (player: Player) => void
  adjustBalance: (player: Player) => void
  specialBonus: (player: Player) => void
  remark: (player: Player) => void
  chips: (account: ChipAccount, dialog: ChipDialog) => void
}

type ActionPlayer = Player & { chips?: ChipAccount | null }

const icon = (Glyph: typeof IconEye) => <Glyph size={16} stroke={strokeFor(16)} />

/** A player's actions, the same in the row's "…" menu and in the details drawer (a phone's card rows have no
 *  menu): View profile; Adjust balance, or a credit player's chips (D / W) from its direct parent only
 *  (spec 2026-11-02 decision 3); Special bonus; Update remark. */
export function usePlayerActions() {
  const agent = useAuthStore(s => s.agent)
  const permissions = useAuthStore(s => s.permissions)
  const chipActor = useChipActor()
  // A module switched off for the whitelabel takes its actions with it (owner 2026-12-10): bonuses the special bonus,
  // agents a credit player's chips.
  const modules = playerListModuleView(useModulesOff())
  const context = { isAgent: Boolean(agent), canGrantSpecialBonus: modules.bonus && (Boolean(agent) || hasPermissionWithNested(permissions, 'players.specialBonus', 'create')), chipsOn: modules.chips }
  const lockedLabel = (u: ActionPlayer) => u.playerType === 'WHITELABEL_CREDIT'
    ? agent ? 'Chips managed by the whitelabel' : 'Moving chips needs agents.credit:update'
    : "Chips managed by the player's agent"
  return (u: ActionPlayer, on: PlayerActionHandlers): MenuItemSpec[] => {
    const can = playerActions(u, context)
    const items: MenuItemSpec[] = [{ key: 'view', label: 'View profile', icon: icon(IconEye), onSelect: () => on.view(u) }]
    if (can.adjustBalance) items.push({ key: 'wallet', label: 'Adjust balance', icon: icon(IconWallet), onSelect: () => on.adjustBalance(u) })
    if (can.chips) {
      const chips = u.chips
      if (chips && chipActor.canManage && isDirectParent(chips, chipActor.agentId)) items.push(
        // A paused deposit still opens: its dialog says why it cannot go through, as the D button's did.
        { key: 'deposit', label: 'Deposit chips', icon: icon(IconArrowDown), onSelect: () => on.chips(chips, 'deposit') },
        { key: 'withdraw', label: 'Withdraw chips', icon: icon(IconArrowUp), onSelect: () => on.chips(chips, 'withdraw') },
      )
      else items.push({ key: 'chips', label: lockedLabel(u), icon: icon(IconCoins), disabled: true, onSelect: () => undefined })
    }
    if (can.specialBonus) items.push({ key: 'bonus', label: 'Special bonus', icon: icon(IconGift), onSelect: () => on.specialBonus(u) })
    if (can.remark) items.push({ key: 'remark', label: 'Update remark', icon: icon(IconEdit), onSelect: () => on.remark(u) })
    return items
  }
}
