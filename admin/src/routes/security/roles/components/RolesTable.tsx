import type { ReactNode } from 'react'
import { IconDots, IconEye, IconPencil, IconShieldHalf, IconTrash } from '@tabler/icons-react'
import type { GraphQLRole } from '../types'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { Card } from '@/ui/components/Card'
import { confirm } from '@/ui/components/confirm'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { Menu, MenuItem, MenuSeparator } from '@/ui/components/Menu'
import { strokeFor } from '@/ui/components/icons'
import { Badge } from '@/ui/components/Badge'
import { Tooltip } from '@/ui/components/Tooltip'
import {
  DELETE_ROLE_TITLE,
  ROW_CONFIRM,
  TABLE_TITLE,
  fitOneLine,
  isShownUpdatedAt,
  permissionCount,
  plural,
  uniqueDomains,
  visibleDomains,
  visiblePermissions,
} from '../rolesManagementModel'
import styles from '../RolesManagementPage.module.css'

type RolesTableProps = {
  /** The rows on the current page. */
  roles: GraphQLRole[]
  /** The card's head: the one search. */
  head?: ReactNode
  fetching: boolean
  /** Left out for a caller without security.roles:update: the row menu then has no Edit role. */
  onEdit?: (role: GraphQLRole) => void
  onView: (role: GraphQLRole) => void
  onDelete: (roleId: string) => void | Promise<void>
  deleting: boolean
  footer?: ReactNode
}

const ROW_ICON = 15
const MENU_ICON = 16
/* How many characters of tags each cell holds on one line at 1280px (the chips' padding is counted in). */
const PERMISSION_BUDGET = 40
const DOMAIN_BUDGET = 44

function Dash() {
  return <span className={styles.dash}>—</span>
}

function PermissionsCell({ role }: { role: GraphQLRole }) {
  if (role.permissions.length === 0) return <Dash />
  const totalPerms = permissionCount(role)
  const { shown, more } = fitOneLine(visiblePermissions(role), (p) => `${p.domain} · ${p.actions.length}`, PERMISSION_BUDGET)

  return (
    <span className={styles.permissions}>
      <span className={styles.permTotal}>
        {totalPerms} {plural(totalPerms, 'permission', 'permissions')}
      </span>
      <span className={styles.chips}>
        {shown.map((permission) => (
          <Tooltip
            key={`${permission.domain}:${permission.actions.join('|')}`}
            content={`${permission.domain}: ${permission.actions.join(', ')}`}
          >
            <span className={styles.permChip}>
              <span className={styles.chipDomain}>{permission.domain}</span>
              <span className={styles.chipDot} aria-hidden="true">•</span>
              <span className={styles.chipCount}>{permission.actions.length}</span>
              <span className={styles.srOnly}>: {permission.actions.join(', ')}</span>
            </span>
          </Tooltip>
        ))}
        {more > 0 ? <span className={styles.permChip}>+{more}</span> : null}
      </span>
    </span>
  )
}

function DomainsCell({ role }: { role: GraphQLRole }) {
  const domains = uniqueDomains(role)
  if (domains.length === 0) return <Dash />
  const { shown, more } = fitOneLine(visibleDomains(domains), (domain) => domain, DOMAIN_BUDGET)

  return (
    <span className={styles.chips}>
      {shown.map((domain) => (
        <Badge key={domain} label={domain} />
      ))}
      {more > 0 ? <Badge label={`+${more}`} /> : null}
    </span>
  )
}

function UpdatedCell({
  updatedAt,
  formatDate,
  formatTime,
}: {
  updatedAt: string
  formatDate: (date: string, formatStr?: string) => string
  formatTime: (date: string, formatStr?: string) => string
}) {
  if (!isShownUpdatedAt(updatedAt)) return <Dash />

  try {
    return (
      <span className={styles.updated}>
        <span className={styles.updatedDate}>{formatDate(updatedAt, 'MMM dd, yyyy')}</span>
        <span className={styles.updatedTime}>{formatTime(updatedAt, 'HH:mm')}</span>
      </span>
    )
  } catch {
    return <Dash />
  }
}

/* The legacy table on the kit Card + DataTable, under the page grammar: no repeated title (the count is the toolbar's
   second line and the export is in the toolbar's menu), the search in the card head, and one row icon: the "…"
   menu holding View, Edit and Delete. Delete keeps the legacy two-step confirmation: this row confirmation invokes
   the page's final confirmation as a nested confirm action, preserving one focus-return chain. */
export function RolesTable({
  roles,
  head,
  fetching,
  onEdit,
  onView,
  onDelete,
  deleting,
  footer,
}: RolesTableProps) {
  const { formatDate, formatTime } = useFormatDate()

  const requestDelete = (role: GraphQLRole) => {
    void confirm({
      title: DELETE_ROLE_TITLE,
      description: (
        <>
          {ROW_CONFIRM.lead} <strong>&quot;{role.name}&quot;</strong>?
          <span className={styles.confirmNote}>{ROW_CONFIRM.note}</span>
        </>
      ),
      confirmLabel: ROW_CONFIRM.confirmLabel,
      cancelLabel: ROW_CONFIRM.cancelLabel,
      tone: 'danger',
      onConfirm: () => onDelete(role.id),
    })
  }

  const icon = (Glyph: typeof IconEye) => <Glyph size={MENU_ICON} stroke={strokeFor(MENU_ICON)} />
  const columns: DataTableColumn<GraphQLRole>[] = [
    {
      key: 'role',
      header: 'Role',
      emphasis: 'key',
      cell: (role) => <span className={styles.roleName}>{role.name}</span>,
    },
    { key: 'permissions', header: 'Permissions', cell: (role) => <PermissionsCell role={role} /> },
    { key: 'domains', header: 'Domains', cell: (role) => <DomainsCell role={role} /> },
    {
      key: 'updated',
      header: 'Updated',
      cell: (role) => (
        <UpdatedCell updatedAt={role.updatedAt} formatDate={formatDate} formatTime={formatTime} />
      ),
    },
  ]

  return (
    <Card body="table" aria-label={TABLE_TITLE}>
      {head ? <div className={styles.cardHead}>{head}</div> : null}
      <DataTable
        columns={columns}
        rows={roles}
        rowKey={(role) => role.id}
        label="Roles"
        state={fetching ? 'loading' : 'ready'}
        width="wide"
        empty={
          <EmptyState
            title="No roles found"
            icon={<IconShieldHalf size={20} stroke={strokeFor(20)} />}
          />
        }
        rowActions={(role) => ({
          primary: (
            <span className={styles.rowActions}>
              <Menu
                trigger={
                  <IconButton
                    size="sm"
                    label={`More actions for ${role.name}`}
                    icon={<IconDots size={ROW_ICON} stroke={strokeFor(ROW_ICON)} />}
                  />
                }
              >
                <MenuItem icon={icon(IconEye)} onSelect={() => onView(role)}>View permissions</MenuItem>
                {onEdit ? <MenuItem icon={icon(IconPencil)} onSelect={() => onEdit(role)}>Edit role</MenuItem> : null}
                <RBACGuard required={[{ domain: 'security.roles', actions: ['delete'] }]} fallback={null}>
                  <MenuSeparator />
                  <MenuItem icon={icon(IconTrash)} tone="danger" disabled={deleting} onSelect={() => requestDelete(role)}>
                    Delete role
                  </MenuItem>
                </RBACGuard>
              </Menu>
            </span>
          ),
        })}
      />
      {footer}
    </Card>
  )
}
