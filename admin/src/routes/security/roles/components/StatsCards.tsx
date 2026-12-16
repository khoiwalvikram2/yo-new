import { useQuery } from '@apollo/client'
import { ROLES_QUERY } from '@/lib/graphql/roles'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { roleStats, type StatsRole } from '../rolesManagementModel'

/* The four legacy figures over every role the query returns (the search never touches them), as one strip of
   segments (the page grammar). The query is this component's own, as before. The legacy Active Rate bar never
   rendered (DashboardStatCard draws it only when `tight` is false, and it defaults to true), so no Meter replaces it. */
export function StatsCards() {
  const { data, loading } = useQuery(ROLES_QUERY, {
    errorPolicy: 'all',
  })
  const roles: StatsRole[] = data?.roles ?? []
  const { totalRoles, totalPermissions, activeRoles, domains, avgPermissionsPerRole } = roleStats(roles)
  // Until the first answer the segments hold their height with placeholders; a refetch keeps the last figures.
  const pending = loading && !data

  return (
    <StatStrip label="Role statistics">
      <Stat variant="bare" label="Total roles" value={totalRoles} note={`${activeRoles} active`} loading={pending} />
      <Stat variant="bare" label="Total permissions" value={totalPermissions} note={`${avgPermissionsPerRole} avg/role`} loading={pending} />
      <Stat variant="bare" label="Domains" value={domains} note={`${totalRoles} roles`} loading={pending} />
      <Stat variant="bare" label="Active rate" value="100%" note={`${activeRoles} of ${totalRoles}`} loading={pending} />
    </StatStrip>
  )
}
