import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { IconPlugConnectedX } from '@tabler/icons-react'
import { EmptyState } from '@/ui/components/EmptyState'
import { Page } from '@/ui/components/Page'
import { buttonClassName } from '@/ui/components/buttonClassName'
import { strokeFor } from '@/ui/components/icons'
import { getAdminDefaultHomePath } from '@/shared/core/adminDefaultHome'
import { MODULE_LABELS, moduleOfPath, type AdminModule } from '@/shared/core/adminModules'
import { useAuthStore } from '@/shared/core/authStore'
import { useModulesOff } from '@/shared/core/moduleAccessStore'

/** Labels that read as plurals ("Agents are switched off"). */
const PLURAL: ReadonlySet<AdminModule> = new Set<AdminModule>(['agents', 'referrals', 'bonuses'])

/**
 * The one route guard for the whitelabel's module switches (owner 2026-12-10), in the shell rather than on each
 * route: an address that belongs to a switched-off module (MODULE_ROUTE_PREFIXES) shows that the module is off,
 * inside the shell, and the page does not mount. The store is empty for a Super Admin, so one is never stopped, and
 * a module switched on again shows its page at once.
 */
export function ModuleOffGuard({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const modulesOff = useModulesOff()
  const isAgent = useAuthStore((s) => s.isAgent())
  const permissions = useAuthStore((s) => s.permissions)

  const module = moduleOfPath(pathname)
  if (module === null || !modulesOff.includes(module)) return <>{children}</>

  const label = MODULE_LABELS[module]
  const home = isAgent ? '/agent' : getAdminDefaultHomePath(permissions)
  return (
    <Page>
      <EmptyState
        role="status"
        title={`${label} ${PLURAL.has(module) ? 'are' : 'is'} switched off for this site`}
        description="This part of the panel is not in use for this site. Its pages and records stay hidden while it is off."
        icon={<IconPlugConnectedX size={22} stroke={strokeFor(22)} />}
        action={
          <Link className={buttonClassName({ variant: 'primary', size: 'sm' })} to={home}>
            Go to dashboard
          </Link>
        }
      />
    </Page>
  )
}
