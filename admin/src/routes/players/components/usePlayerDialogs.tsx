import { useState, type ReactNode } from 'react'
import { ChipTransferModal, CreditReferenceModal, type ChipAccount } from '@/modules/chips'
import type { Player } from '@/shared/types/player'
import { BalanceAdjustmentModal } from './BalanceAdjustmentModal'
import { RemarkDialog } from './RemarkDialog'
import { SpecialBonusModal } from './SpecialBonusModal'
import type { ChipDialog } from './usePlayerActions'

type Open =
  | { kind: 'balance' | 'bonus' | 'remark'; player: Player }
  | { kind: ChipDialog; account: ChipAccount }

/** The dialogs a player's actions open, from its row's menu or its drawer, one at a time. Each change made
 *  through them asks the list again (`onDone`). */
export function usePlayerDialogs(onDone: () => void) {
  const [open, setOpen] = useState<Open | null>(null)
  const close = () => setOpen(null)
  const player = open && 'player' in open ? open.player : null
  const account = open && 'account' in open ? open.account : null
  const dialogs: ReactNode = <>
    <BalanceAdjustmentModal open={open?.kind === 'balance'} player={open?.kind === 'balance' ? player : null} onClose={close} onSuccess={onDone} />
    <SpecialBonusModal open={open?.kind === 'bonus'} player={open?.kind === 'bonus' ? player : null} onClose={close} onSuccess={onDone} />
    <RemarkDialog key={open?.kind === 'remark' ? player?.id : 'closed'} player={open?.kind === 'remark' ? player : null} onClose={close} onSaved={onDone} />
    {account && (open?.kind === 'deposit' || open?.kind === 'withdraw') ? <ChipTransferModal open onOpenChange={next => { if (!next) close() }} account={account} direction={open.kind} onDone={() => onDone()} /> : null}
    {account && open?.kind === 'creditReference' ? <CreditReferenceModal open onOpenChange={next => { if (!next) close() }} account={account} onDone={() => onDone()} /> : null}
  </>
  return {
    open: {
      adjustBalance: (p: Player) => setOpen({ kind: 'balance', player: p }),
      specialBonus: (p: Player) => setOpen({ kind: 'bonus', player: p }),
      remark: (p: Player) => setOpen({ kind: 'remark', player: p }),
      chips: (a: ChipAccount, kind: ChipDialog) => setOpen({ kind, account: a }),
    },
    dialogs,
  }
}
