import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowDownCircle, ArrowUpCircle, FileText, Gift, Lock, LogOut, Ticket, UserRound, Users } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { useFeatureFlags, useParsedSettings } from '../../hooks/useAppSettings'
import { formatAmount } from '../../lib/currency'
import { hasOpenBetProducts } from '../../lib/openBets'

/**
 * The signed-in "Your account" list, shared by the rail drawer (NovaWorkspace, 801px and up) and the header's
 * phone sheet (Topbar ProfileDrawer), so both show the same rows. Funding stays behind
 * !settings.hideDW && !isCreditPlayer; bonus and referral behind their flags and credit play. A credit player's
 * wallet group shows their chips (Balance, Exposure, Available) instead, with a note that their agent manages them.
 */
export default function AccountLinks({ onClose, onChangePassword, onLogout }: { onClose: () => void; onChangePassword: () => void; onLogout: () => void }) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const features = useFeatureFlags()
  const settings = useParsedSettings()
  const isCreditPlayer = user?.playerType === 'AGENT_CREDIT' || user?.playerType === 'WHITELABEL_CREDIT'
  const funding = !settings.hideDW && !isCreditPlayer
  const bonuses = (features.bonusesEnabled ?? true) && !isCreditPlayer
  const referrals = features.referralsEnabled && !isCreditPlayer
  // Credit players (D/W chips): their chips are the wallet cash, so they get the header wallet's figures (Topbar):
  // Balance, Exposure and Available = balance - exposure, never below 0. There is no credit reference.
  const balance = Number(user?.balance) || 0
  const exposure = Math.abs(Number(user?.exposure) || 0)
  const available = Math.max(0, balance - exposure)

  return <div className="nova-panel-links">
    <p>{t('nova.welcomeBack')} <strong>{user?.username}</strong>.</p>
    {(isCreditPlayer || funding || bonuses || referrals) && <>
      <h3 className="nova-panel-group">{t('statements.tabs.wallet')}</h3>
      {isCreditPlayer && <>
        <dl className="nova-panel-chips">
          <div><dt>{t('financial.balance')}</dt><dd>{formatAmount(balance)}</dd></div>
          <div><dt>{t('wallet.exposure')}</dt><dd>{formatAmount(exposure)}</dd></div>
          <div><dt>{t('financial.available')}</dt><dd>{formatAmount(available)}</dd></div>
        </dl>
        <p className="nova-panel-note">{t('wallet.chipsManagedByAgent')}</p>
      </>}
      {/* data-tone colours each row's icon (nova-modals.css; owner 2026-11-02). */}
      {funding && <><Link to="/deposit" data-tone="green" onClick={onClose}>{t('nav.deposit')} <ArrowDownCircle size={17} /></Link>
        <Link to="/withdrawal" data-tone="orange" onClick={onClose}>{t('nav.withdrawal')} <ArrowUpCircle size={17} /></Link></>}
      {bonuses && <Link to="/bonus" data-tone="pink" onClick={onClose}>{t('nav.bonus')} <Gift size={17} /></Link>}
      {referrals && <Link to="/referral" data-tone="violet" onClick={onClose}>{t('referral.title')} <Users size={17} /></Link>}
      <hr className="nova-panel-divider" />
    </>}
    {/* My Bets lists open sports and matka bets only. */}
    {hasOpenBetProducts(features) && <Link to="/my-bets" data-tone="teal" onClick={onClose}>{t('nav.myBets')} <Ticket size={17} /></Link>}
    <Link to="/statements" data-tone="blue" onClick={onClose}>{t('nav.statements')} <FileText size={17} /></Link>
    <Link to="/settings" data-tone="cyan" onClick={onClose}>{t('nova.accountSettings')} <UserRound size={17} /></Link>
    <button type="button" className="nova-panel-action" data-tone="amber" onClick={onChangePassword}>{t('settings.changePassword')} <Lock size={17} /></button>
    <button type="button" className="nova-panel-action is-logout" data-tone="red" onClick={onLogout}>{t('nav.logout')} <LogOut size={17} /></button>
  </div>
}
