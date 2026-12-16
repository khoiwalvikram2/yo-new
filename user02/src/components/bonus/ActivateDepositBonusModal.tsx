import { AlertTriangle, Gift, RefreshCw } from 'lucide-react'
import ModalSurface from '../modals/ModalSurface'
import { BonusTerms, type BonusTermsInfo } from './BonusTerms'
import { siblingsForfeitSentence } from './depositGroups'
// Matchbook modal styles (.bon-modal); the modal renders in a portal, outside the page's .nova-acct scope.
import '@/styles/account/bonus.css'

type BonusInfo = BonusTermsInfo & {
  distributionType?: string
}

type Props = {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  bonus: BonusInfo | null
  /** The other cards from the same deposit that can still be taken; the backend forfeits them when this one is. */
  otherBonusCount: number
  isLoading?: boolean
}

/**
 * The player confirms a bonus before it is activated (client spec, owner 2026-12-12): its terms, and when its deposit
 * gave other cards, that those will be forfeited (one bonus per deposit). Only for a player with no active bonus; with
 * one, SwitchBonusModal asks to forfeit that first.
 */
export function ActivateDepositBonusModal({ isOpen, onClose, onConfirm, bonus, otherBonusCount, isLoading = false }: Props) {
  if (!isOpen || !bonus) return null
  const claim = bonus.distributionType === 'instant_cash'
  const verb = claim ? 'Claim' : 'Activate'

  return (
    <ModalSurface open={isOpen} onClose={onClose} title={`${verb} Bonus?`} size="md" dismissible={!isLoading} className="nova-activate-bonus-modal bon-modal">
      <div className="nova-modal-body bon-switch">
        <div className="nova-modal-summary bon-switch-card is-new">
          <div className="bon-switch-kicker">
            <Gift aria-hidden="true" />
            <span>{claim ? 'Bonus (will be claimed)' : 'Bonus (will be activated)'}</span>
          </div>
          <BonusTerms bonus={bonus} />
        </div>
        {otherBonusCount > 0 && (
          <div className="nova-modal-notice bon-switch-warn">
            <AlertTriangle aria-hidden="true" />
            <p>{siblingsForfeitSentence(otherBonusCount)}</p>
          </div>
        )}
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
