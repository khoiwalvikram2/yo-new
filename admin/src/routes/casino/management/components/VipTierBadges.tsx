import { IconCrown } from '@tabler/icons-react'
import { useMemo } from 'react'
import { useQuery } from '@apollo/client'
import { GAME_VIP_TIERS } from '@/lib/graphql/casino'
import { Spinner } from '@/ui/components/Spinner'
import { Badge } from '@/ui/components/Badge'
import type { GameVipTier, VipTier } from '../casinoManagementModel'
import styles from '../ManagementPage.module.css'

interface VipTierBadgesProps {
  gameId: string
  vipTiers: VipTier[]
  onManage: () => void
}

interface GameVipTiersData { gameVipTiers: GameVipTier[] }

export function VipTierBadges({ gameId, vipTiers, onManage }: VipTierBadgesProps) {
  const { data, loading } = useQuery<GameVipTiersData>(GAME_VIP_TIERS, {
    variables: { gameId },
    skip: !gameId,
    errorPolicy: 'all',
    fetchPolicy: 'cache-and-network',
  })
  const enabledTiers = useMemo(
    () => (data?.gameVipTiers ?? []).filter((setting) => setting.enabled),
    [data?.gameVipTiers],
  )

  if (loading) return <Spinner size="sm" label="Loading VIP tiers" />

  return (
    <button type="button" onClick={onManage} className={styles.tierBadges} title="Click to manage VIP tiers">
      {enabledTiers.length === 0 ? (
        <Badge label="Default" />
      ) : (
        <>
          {enabledTiers.slice(0, 2).map((setting) => {
            const tier = vipTiers.find((candidate) => candidate.id === setting.tierId)
            return tier ? (
              <Badge key={setting.tierId} icon={<IconCrown size={12} stroke={1.75} />} label={tier.name} />
            ) : null
          })}
          {enabledTiers.length > 2 ? <Badge label={`+${enabledTiers.length - 2}`} /> : null}
        </>
      )}
    </button>
  )
}
