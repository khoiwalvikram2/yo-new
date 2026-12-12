import { AlertTriangle, Gift, RefreshCw } from 'lucide-react'
import ModalSurface from '../modals/ModalSurface'
import { formatAmount } from '@/lib/currency'
import type { CurrencyCode } from '@/types'
import { siblingsForfeitSentence } from './depositGroups'
// Matchbook modal styles (.bon-modal); the modal renders in a portal, outside the page's .nova-acct scope.
import '@/styles/account/bonus.css'

type BonusInfo = {
  name: string
  amount: number
  currency?: string
  distributionType?: string
}

type Props = {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  bonus: BonusInfo | null
  /** The other cards from the same deposit; the backend forfeits them when this one is taken. */
  otherBonusCount: number
  isLoading?: boolean
}

/**
 * One bonus per deposit (owner 2026-12-12): taking a card forfeits the deposit's other cards, so the player confirms
 * first. Only for a player with no active bonus; with one, SwitchBonusModal asks to forfeit that first.
 */
export function ActivateDepositBonusModal({ isOpen, onClose, onConfirm, bonus, otherBonusCount, isLoading = false }: Props) {
  if (!isOpen || !bonus) return null
  const claim = bonus.distributionType === 'instant_cash'
  const verb = claim ? 'Claim' : 'Activate'

  return (
    <ModalSurface open={isOpen} onClose={onClose} title={`${verb} Bonus?`} size="md" dismissible={!isLoading} className="nova-activate-bonus-modal bon-modal">
      <div className="nova-modal-body bon-switch">
        <div className="nova-modal-notice bon-switch-warn">
          <AlertTriangle aria-hidden="true" />
          <p>
            {verb} <strong>{bonus.name}</strong>? {siblingsForfeitSentence(otherBonusCount)}
          </p>
        </div>
        <div className="nova-modal-summary bon-switch-card is-new">
          <div className="bon-switch-kicker">
            <Gift aria-hidden="true" />
            <span>{claim ? 'Bonus (will be claimed)' : 'Bonus (will be activated)'}</span>
          </div>
          <p className="bon-switch-name">{bonus.name}</p>
          <p className="bon-switch-amount">{formatAmount(bonus.amount, bonus.currency as CurrencyCode)}</p>
        </div>
      </div>
      <div className="nova-modal-footer nova-modal-actions bon-switch-footer">
        <button type="button" onClick={onClose} disabled={isLoading} className="nova-button nova-button-secondary flex-1">
          Cancel
        </button>
        <button type="button" onClick={onConfirm} disabled={isLoading} aria-busy={isLoading || undefined} className="nova-button flex-1">
          {isLoading ? (
            <span className="flex items-center justify-center gap-2">
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
              {claim ? 'Claiming...' : 'Activating...'}
            </span>
          ) : verb}
        </button>
      </div>
    </ModalSurface>
  )
}
