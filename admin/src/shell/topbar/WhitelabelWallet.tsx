import { useNavigate } from 'react-router-dom'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useModuleOn } from '@/shared/core/moduleAccessStore'
import type { WalletWidgetProps } from './WalletParts'
import { useWhitelabelCredit } from './useWhitelabelCredit'
import { WhitelabelWalletView } from './WhitelabelWalletView'

/**
 * Topbar wallet for Whitelabel Admins, mounted once by the Topbar with compact = isSmallScreen (decision 2).
 * The Topbar alone decides visibility; this widget has no role check, as WhitelabelCreditIndicator had none.
 */
export function WhitelabelWallet({ compact }: WalletWidgetProps) {
  const navigate = useNavigate()
  const { formatAmount } = useCurrency()
  const state = useWhitelabelCredit()
  // Agents switched off for the whitelabel take the Chips page with them (owner 2026-12-10), so no link to it.
  const agentsOn = useModuleOn('agents')

  return (
    <WhitelabelWalletView
      state={state}
      compact={compact}
      formatAmount={formatAmount}
      onViewDetails={agentsOn ? () => navigate('/credit') : undefined}
    />
  )
}
