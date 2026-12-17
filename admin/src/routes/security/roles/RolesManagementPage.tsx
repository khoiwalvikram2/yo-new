import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@apollo/client'
import { IconAlertTriangle, IconDownload, IconLock, IconPlus, IconRefresh } from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'
import { DELETE_RBAC_ROLE_MUTATION, ROLES_QUERY } from '@/lib/graphql/roles'
import { ROUTES } from '@/shared/core/constants'
import { useAuthStore } from '@/shared/core/authStore'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { useTableExport } from '@/shared/hooks/useTableExport'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { notify } from '@/shared/services/notification'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { Button } from '@/ui/components/Button'
import { confirm } from '@/ui/components/confirm'
import { MenuItem } from '@/ui/components/Menu'
import { strokeFor } from '@/ui/components/icons'
import { Notice } from '@/ui/components/Notice'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Pagination } from '@/ui/components/Pagination'
import { FiltersBar } from './components/FiltersBar'
import { RolesTable } from './components/RolesTable'
import { StatsCards } from './components/StatsCards'
import { ViewRoleModal } from './components/ViewRoleModal'
import {
  ACCESS_DENIED,
  DEFAULT_PAGE_SIZE,
  DELETE_ROLE_TITLE,
  LOAD_ERROR_FALLBACK,
  LOAD_ERROR_TITLE,
  MODAL_CONFIRM,
  PAGE_SIZE_OPTIONS,
  PAGE_TITLE,
  clampPage,
  exportTitle,
  filterRoles,
  pageSlice,
  roleCountLabel,
  roleEditPath,
  roleExportColumns,
  withoutOffModuleGrants,
} from './rolesManagementModel'
import type { GraphQLRole } from './types'
import styles from './RolesManagementPage.module.css'

type RolesResult = { roles?: GraphQLRole[] | null }
type DeleteRoleResult = {
  deleteRBACRole?: { success: boolean; message?: string | null } | null
}
const EMPTY_ROLES: GraphQLRole[] = []

export default function RolesManagementPage() {
  const [searchText, setSearchText] = useState('')
  const [roleToView, setRoleToView] = useState<GraphQLRole | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [dismissedError, setDismissedError] = useState<Error | null>(null)
  const navigate = useNavigate()
  const pageEyebrow = usePageEyebrow()
  const { formatDate } = useFormatDate()
  const permissions = useAuthStore((state) => state.permissions)
  const hasReadPermission = hasPermissionWithNested(permissions, 'security.roles', 'view')
  // Each option shows only to a caller who may use it (owner 2026-12-17): Create role used to show to anyone
  // holding update, and Edit role to everyone.
  const canCreate = hasPermissionWithNested(permissions, 'security.roles', 'create')
  const canUpdate = hasPermissionWithNested(permissions, 'security.roles', 'update')

  const {
    data: rolesData,
    loading: rolesLoading,
    error: rolesError,
    refetch,
  } = useQuery<RolesResult>(ROLES_QUERY, {
    errorPolicy: 'all',
    skip: !hasReadPermission,
  })

  const [deleteRole, { loading: deleting }] = useMutation<DeleteRoleResult, { id: string }>(
    DELETE_RBAC_ROLE_MUTATION,
    {
      // The outcome is toasted below; the global notification link stays quiet (it toasted it twice).
      context: { skipNotification: true },
      onCompleted: (data) => {
        if (data.deleteRBACRole?.success) {
          notify.success(data.deleteRBACRole.message || 'Role deleted successfully!')
          void refetch()
          return
        }
        notify.error(data.deleteRBACRole?.message || 'Failed to delete role')
      },
      onError: (error) => {
        notify.error(error.message || 'Failed to delete role')
      },
    },
  )

  // Nothing of a module the whitelabel switched off is listed (owner 2026-12-10); empty for a Super Admin.
  const modulesOff = useModulesOff()
  const roles = useMemo(() => withoutOffModuleGrants(rolesData?.roles ?? EMPTY_ROLES, modulesOff), [rolesData, modulesOff])
  const filteredRoles = useMemo(() => filterRoles(roles, searchText), [roles, searchText])
  const visiblePage = clampPage(currentPage, filteredRoles.length, pageSize)
  const paginatedRoles = useMemo(
    () => pageSlice(filteredRoles, visiblePage, pageSize),
    [filteredRoles, pageSize, visiblePage],
  )

  // The export covers every role the search matched, on every page (N001), as the count does.
  const exportColumns = useMemo(() => roleExportColumns(formatDate), [formatDate])
  const { exporting, handleExport } = useTableExport({
    data: filteredRoles,
    columns: exportColumns,
    filename: 'Roles',
    sheetName: 'Roles',
    title: exportTitle(filteredRoles.length),
  })
  const countLabel = roleCountLabel(filteredRoles.length)

  const handleDelete = async (roleId: string) => {
    const role = roles.find((candidate) => candidate.id === roleId)
    if (!role) return

    await confirm({
      title: DELETE_ROLE_TITLE,
      description: (
        <>
          {MODAL_CONFIRM.lead} <strong>&quot;{role.name}&quot;</strong>?
          <span className={styles.confirmNote}>{MODAL_CONFIRM.note}</span>
        </>
      ),
      confirmLabel: MODAL_CONFIRM.confirmLabel,
      cancelLabel: MODAL_CONFIRM.cancelLabel,
      tone: 'danger',
      onConfirm: async () => {
        await deleteRole({ variables: { id: role.id } })
      },
    })
  }

  if (!hasReadPermission) {
    return (
      <Page maxWidth="wide" className={styles.content}>
        <PageHeader title={PAGE_TITLE} sub={pageEyebrow} />
        <Notice
          tone="error"
          icon={<IconLock size={18} stroke={strokeFor(18)} />}
          title={ACCESS_DENIED.title}
        >
          {ACCESS_DENIED.text}
          <span className={styles.accessRequirement}>
            {ACCESS_DENIED.requirementLead}{' '}
            <code className={styles.accessCode}>{ACCESS_DENIED.requirement}</code>
          </span>
        </Notice>
      </Page>
    )
  }

  return (
    <Page maxWidth="wide" className={styles.content}>
      <PageHeader
        title={PAGE_TITLE}
        sub={pageEyebrow ? `${pageEyebrow} · ${countLabel}` : countLabel}
        actions={
          canCreate ? (
            <Button
              variant="primary"
              size="sm"
              icon={<IconPlus size={15} stroke={strokeFor(15)} />}
              onClick={() => navigate(ROUTES.SECURITY_ROLES_CREATE)}
            >
              Create role
            </Button>
          ) : null
        }
        menu={
          <>
            <MenuItem
              icon={<IconRefresh size={16} stroke={strokeFor(16)} />}
              disabled={rolesLoading}
              onSelect={() => {
                setDismissedError(null)
                void refetch()
              }}
            >
              Refresh
            </MenuItem>
            <MenuItem
              icon={<IconDownload size={16} stroke={strokeFor(16)} />}
              disabled={!filteredRoles.length || rolesLoading || exporting}
              onSelect={() => void handleExport()}
            >
              Export Excel
            </MenuItem>
          </>
        }
      />

      {rolesError && rolesError !== dismissedError ? (
        <Notice
          tone="error"
          live="polite"
          icon={<IconAlertTriangle size={18} stroke={strokeFor(18)} />}
          title={LOAD_ERROR_TITLE}
          action={
            <Button variant="link" size="sm" onClick={() => setDismissedError(rolesError)}>
              Dismiss
            </Button>
          }
        >
          {rolesError.message || LOAD_ERROR_FALLBACK}
        </Notice>
      ) : null}

      <StatsCards />

      <RolesTable
        roles={paginatedRoles}
        head={
          <FiltersBar
            query={searchText}
            onChangeQuery={setSearchText}
            onClearAll={() => setSearchText('')}
          />
        }
        fetching={rolesLoading}
        onEdit={canUpdate ? (role) => navigate(roleEditPath(role.id)) : undefined}
        onView={setRoleToView}
        onDelete={handleDelete}
        deleting={deleting}
        footer={
          filteredRoles.length > 0 ? (
            <Pagination
              current={visiblePage}
              pageSize={pageSize}
              total={filteredRoles.length}
              onChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemName="roles"
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              variant="embedded"
            />
          ) : undefined
        }
      />

      <ViewRoleModal
        open={roleToView !== null}
        role={roleToView}
        onClose={() => setRoleToView(null)}
      />
    </Page>
  )
}
