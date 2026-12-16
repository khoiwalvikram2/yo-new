import { RBACGuard } from '@/shared/core/RBACGuard'
import { Button } from '@/ui/components/Button'
import { Card } from '@/ui/components/Card'
import { DescriptionList } from '@/ui/components/DescriptionList'
import { EmptyState } from '@/ui/components/EmptyState'
import { Notice } from '@/ui/components/Notice'
import { useProductsOn } from '@/shared/core/moduleAccessStore'
import type { ProductModule } from '@/shared/core/adminModules'
import type { PlayerProfile } from '../profileModel'
import styles from '../PlayerProfile.module.css'
const MAX_BET: Record<ProductModule, { term: string; field: 'maxBetSports' | 'maxBetCasino' | 'maxBetMatka' }> = {
  sports: { term: 'Max bet - sports', field: 'maxBetSports' },
  casino: { term: 'Max bet - casino', field: 'maxBetCasino' },
  matka: { term: 'Max bet - Matka', field: 'maxBetMatka' },
}

export function ResponsibleGamingTab({ profile }: { playerId: string; profile: PlayerProfile }) {
  // A product switched off for the whitelabel has no max bet line here.
  const productsOn = useProductsOn()
  if (!profile) return <EmptyState title="No profile data" />
  const limits = profile.limits || {}
  const shown = (value?: number | null) => value ? value.toLocaleString() : 'Not set'
  return <div className={styles.stack}>
    <Card title="Betting limits" sub="Player betting restrictions and controls" tools={<RBACGuard required={[{ domain: 'players.responsible-gaming', actions: ['update'] }]}><Button disabled title="Limit changes are not connected to a server action">Update limits</Button></RBACGuard>}>
      <DescriptionList items={[
        { term: 'Daily stake limit', value: shown(limits.dailyStakeLimit) }, { term: 'Weekly stake limit', value: shown(limits.weeklyStakeLimit) },
        ...productsOn.map((product) => ({ term: MAX_BET[product].term, value: shown(limits[MAX_BET[product].field]) })),
        { term: 'Exposure cap override', value: shown(limits.exposureCapOverride) }, { term: 'Cooldown period', value: limits.cooldownSeconds ? `${limits.cooldownSeconds} seconds` : 'Not set' },
      ]} />
      <Notice title="Limits are read-only" tone="info">The existing limits editor is not connected to a server mutation. This screen displays the configured values without claiming to save changes.</Notice>
    </Card>
    <Card title="Self-exclusion" sub="Player self-exclusion and responsible gaming controls">
      <Notice title="Self-exclusion data is not available" tone="info">The current profile query does not provide cooling-off, self-exclusion or reality-check settings. Their status cannot be confirmed from this screen.</Notice>
      <RBACGuard required={[{ domain: 'players.responsible-gaming', actions: ['update'] }]}><div className={styles.actions}><Button disabled>Set cooling-off period</Button><Button disabled variant="danger">Initiate self-exclusion</Button></div></RBACGuard>
    </Card>
  </div>
}

