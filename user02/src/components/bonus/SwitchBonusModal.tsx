import { AlertTriangle, ArrowRightLeft, Gift, RefreshCw } from 'lucide-react'
import ModalSurface from '../modals/ModalSurface'
import { formatAmount } from '@/lib/currency'
import type { CurrencyCode } from '@/types'
import { siblingsForfeitSentence } from './depositGroups'
// Matchbook modal styles (.bon-modal); the modal renders in a portal, outside the page's .nova-acct scope.
import '@/styles/account/bonus.css'

type BonusInfo = {
  id: string
  name: string
  amount: number
  currency?: string
  wagered?: number
  rollingX?: number
}

type SwitchBonusModalProps = {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  currentBonus: BonusInfo | null
  newBonus: BonusInfo | null
  isLoading?: boolean
  /** The other cards from the new bonus's deposit; the backend forfeits them too (one bonus per deposit). */
  otherBonusCount?: number
}

/**
 * A player with an active bonus must first forfeit it before another is activated (owner 2026-12-12); confirming
 * runs switchBonus, which forfeits the active bonus and then activates the new one.
 */
export function SwitchBonusModal({
  isOpen,
  onClose,
  onConfirm,
  currentBonus,
  newBonus,
  isLoading = false,
  otherBonusCount = 0,
}: SwitchBonusModalProps) {
  if (!isOpen) return null

  return (
    <ModalSurface open={isOpen} onClose={onClose} title="Forfeit Active Bonus?" size="md" dismissible={!isLoading} className="nova-switch-bonus-modal bon-modal">

        {/* Content */}
        <div className="nova-modal-body bon-switch">
          {/* Warning */}
          <div className="nova-modal-notice bon-switch-warn">
            <AlertTriangle aria-hidden="true" />
            <div>
              <p className="bon-switch-warn-title">You already have an active bonus</p>
              <p>
                To activate a new bonus, you must first forfeit your current active bonus. Its balance will be removed from your bonus wallet and its wagering progress will be lost.
              </p>
              {otherBonusCount > 0 && (
                <p className="bon-switch-warn-extra">
                  {siblingsForfeitSentence(otherBonusCount, true)}
                </p>
              )}
            </div>
          </div>

          {/* Current Bonus */}
          {currentBonus && (
            <div className="nova-modal-summary bon-switch-card is-current">
              <div className="bon-switch-kicker">
                <Gift aria-hidden="true" />
                <span>Current Active Bonus (will be forfeited)</span>
              </div>
              <p className="bon-switch-name">{currentBonus.name}</p>
              <p className="bon-switch-amount">
                {formatAmount(currentBonus.amount, currentBonus.currency as CurrencyCode)}
                <span>will be removed</span>
              </p>
              {currentBonus.rollingX != null && currentBonus.rollingX > 0 && (
                <div className="bon-switch-meta">
                  <span>Wagering Progress:</span>
                  <span>
                    {(currentBonus.wagered || 0).toLocaleString()} / {currentBonus.rollingX.toLocaleString()}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Arrow */}
          <div className="bon-switch-arrow" aria-hidden="true">
            <ArrowRightLeft />
          </div>

          {/* New Bonus */}
          {newBonus && (
            <div className="nova-modal-summary bon-switch-card is-new">
              <div className="bon-switch-kicker">
                <Gift aria-hidden="true" />
                <span>New Bonus (will be activated)</span>
              </div>
              <p className="bon-switch-name">{newBonus.name}</p>
              <p className="bon-switch-amount">
                {formatAmount(newBonus.amount, newBonus.currency as CurrencyCode)}
                <span>will be available</span>
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="nova-modal-footer nova-modal-actions bon-switch-footer">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="nova-button nova-button-secondary flex-1"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className="nova-button flex-1"
          >
            {isLoading ? (
              <span className="flex items-center justify-center gap-2">
                <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                Forfeiting...
              </span>
            ) : (
              'Forfeit and Activate'
            )}
          </button>
        </div>
    </ModalSurface>
  )
}
