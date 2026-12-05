import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { IconSelector } from '@tabler/icons-react'
import { useCurrentWhitelabel } from '@/shared/core/useWhitelabels'
import { usePlatformWide } from '@/shared/core/platformScope'
import { Popover } from '@/ui/components/Popover'
import { AgentCommissionWallet } from '../topbar/AgentCommissionWallet'
import { AgentCreditWallet } from '../topbar/AgentCreditWallet'
import { AgentSharingWallet } from '../topbar/AgentSharingWallet'
import { NotificationBell } from '../topbar/NotificationBell'
import { SuperAdminSwitcher } from '../topbar/SuperAdminSwitcher'
import { TenantCurrencyControls } from '../topbar/TenantCurrencyControls'
import type { TopbarRoles } from '../topbar/topbarRoles'
import { useTopbarRoles } from '../topbar/useTopbarRoles'
import { WhitelabelWallet } from '../topbar/WhitelabelWallet'
import { DEFAULT_BRAND_NAME, brandInitials, shellWhitelabelName } from '../whitelabelName'
import styles from './SidebarParts.module.css'

/** "rosebet.club" draws as the mockup's wordmark: the name, then its domain ending in a lighter weight. */
function splitWordmark(name: string): [string, string] {
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
}

function BrandFace({ name, logoUrl, chevron }: { name: string | null; logoUrl?: string; chevron: boolean }) {
  const [head, tail] = splitWordmark(name ?? DEFAULT_BRAND_NAME)
  return (
    <>
      {logoUrl ? (
        <span className={`${styles.logo} ${styles.logoImage}`} aria-hidden="true">
          <img src={logoUrl} alt="" />
        </span>
      ) : (
        <span className={styles.logo} aria-hidden="true">{brandInitials(name)}</span>
      )}
      <span className={styles.wordmark}>
        {head}
        {tail ? <span>{tail}</span> : null}
      </span>
      {chevron ? (
        <span className={styles.selector} aria-hidden="true">
          <IconSelector stroke={1.7} />
        </span>
      ) : null}
    </>
  )
}

const BrandButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function BrandButton(props, ref) {
  return <button ref={ref} type="button" className={styles.brand} {...props} />
})

/** What the whitelabel row opens, by role: the super admin's switcher, tenant and currency, or the wallet. */
function BrandMenu({ roles }: { roles: TopbarRoles }) {
  return (
    <div className={styles.brandMenu}>
      {roles.isSuperAdmin ? <SuperAdminSwitcher compact={false} /> : null}
      {roles.showTenantCurrency ? <TenantCurrencyControls compact={false} /> : null}
      {roles.wallet === 'whitelabel' ? <WhitelabelWallet compact={false} /> : null}
      {roles.wallet === 'agentCredit' ? <AgentCreditWallet compact={false} /> : null}
      {roles.wallet === 'agentSharing' ? <AgentSharingWallet compact={false} /> : null}
      {roles.wallet === 'agentCommission' ? <AgentCommissionWallet compact={false} /> : null}
    </div>
  )
}

/**
 * The sidebar header (spec 5.7): the current whitelabel's own logo and name (the platform's for all whitelabels
 * at once). For a super admin the row is the
 * whitelabel switcher (with a selector chevron); for others with a wallet or tenant controls it opens those. The
 * Alerts and Tasks bells sit beside it for the roles that have them.
 */
export function SidebarBrand() {
  const roles = useTopbarRoles()
  const { whitelabel: current } = useCurrentWhitelabel()
  // For all whitelabels at once there is no current one: the row shows the platform, not the last one picked.
  const whitelabel = usePlatformWide() ? null : current
  const name = shellWhitelabelName(whitelabel)
  const shownName = name ?? DEFAULT_BRAND_NAME
  const opens = roles.isSuperAdmin || roles.showTenantCurrency || roles.wallet !== null
  const face = <BrandFace name={name} logoUrl={whitelabel?.logoUrl || undefined} chevron={opens} />

  return (
    <div className={styles.head}>
      {opens ? (
        <Popover
          placement="bottom-start"
          label={roles.isSuperAdmin ? 'Switch whitelabel' : shownName}
          trigger={
            <BrandButton aria-label={roles.isSuperAdmin ? `Whitelabel ${shownName}. Switch whitelabel` : `${shownName}. Wallet and settings`}>
              {face}
            </BrandButton>
          }
        >
          <BrandMenu roles={roles} />
        </Popover>
      ) : (
        <div className={styles.brand}>
          {face}
        </div>
      )}
      {roles.showGeneralBell ? <NotificationBell category="general" /> : null}
      {roles.showTaskBell ? <NotificationBell category="task" /> : null}
    </div>
  )
}
