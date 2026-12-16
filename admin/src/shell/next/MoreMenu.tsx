import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconBell, IconDots, IconDownload, IconListCheck, IconSparkles, IconStar } from '@tabler/icons-react'
import { useAuthStore } from '@/shared/core/authStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useUIStore } from '@/shared/core/uiStore'
import { AiAssistantPanel } from '@/modules/aiAssistant/AiAssistantPanel'
import { Drawer } from '@/ui/components/Drawer'
import { IconButton } from '@/ui/components/IconButton'
import { Menu, MenuItem, MenuSeparator } from '@/ui/components/Menu'
import { NotificationList } from '../topbar/NotificationList'
import { useNotificationBell } from '../topbar/useNotificationBell'
import { useTopbarRoles } from '../topbar/useTopbarRoles'
import { normalizePath } from '../paths'
import type { ShellSection } from '../shellTypes'
import { FavouritesPanel } from '../ToolRail'
import styles from './MoreMenu.module.css'

const EXPORT_CENTER_PATH = '/reporting/exports'

type Tool = 'assistant' | 'alerts' | 'tasks' | 'favourites'

/** One notification list in a drawer; the bell's data is read only while the drawer is mounted. */
function NotificationDrawer({ category, onClose }: { category: 'general' | 'task'; onClose: () => void }) {
  const { formatAmount } = useCurrency()
  const state = useNotificationBell(category, true)
  const title = category === 'general' ? 'Alerts' : 'Tasks'
  return (
    <Drawer open onOpenChange={(open) => { if (!open) onClose() }} title={title}>
      <NotificationList variant="sheet" category={category} titleId={`more-${category}-title`} notifications={state.notifications}
        loading={state.listLoading} formatAmount={formatAmount} onNotificationClick={state.onNotificationClick}
        onMarkAllAsRead={state.onMarkAllAsRead} onViewAll={() => { onClose(); state.onViewAll() }} />
    </Drawer>
  )
}

function FavouritesDrawer({ sections, activeTo, onClose }: { sections: readonly ShellSection[]; activeTo: string | null; onClose: () => void }) {
  return (
    <Drawer open onOpenChange={(open) => { if (!open) onClose() }} title="Favourites" sub="Saved pages">
      <FavouritesPanel sections={sections} activeTo={activeTo} onNavigate={onClose} />
    </Drawer>
  )
}

export interface MoreMenuProps {
  extra?: ReactNode
  /** the user's navigation: decides whether the Export Center is offered, and resolves the saved pages */
  sections: readonly ShellSection[]
  /** the normalised path of the page in view */
  activeTo: string | null
}

/** The round "…" at the toolbar's right: the shell's tools. The page's own actions sit beside it in the toolbar. */
export function MoreMenu({ extra, sections, activeTo }: MoreMenuProps) {
  const navigate = useNavigate()
  const roles = useTopbarRoles()
  const user = useAuthStore((state) => state.user)
  const isAgent = useAuthStore((state) => state.isAgent())
  const tenant = useUIStore((state) => state.tenant)
  const directorMode = useUIStore((state) => state.directorMode)
  const selectedWhitelabel = useUIStore((state) => state.selectedWhitelabelId)
  const [tool, setTool] = useState<Tool | null>(null)
  const close = () => setTool(null)
  const canAssist = Boolean(user) && !isAgent
  const hasExportCenter = sections.some((section) => section.rows.some((row) => normalizePath(row.to) === EXPORT_CENTER_PATH))
  const hasLiveTool = canAssist || roles.showGeneralBell || roles.showTaskBell
  return (
    <>
      <Menu trigger={<IconButton className={styles.more} label="More actions" icon={<IconDots size={20} stroke={2.4} />} />}>
        {extra}
        {canAssist && <MenuItem icon={<IconSparkles size={16} />} onSelect={() => setTool('assistant')}>Assistant</MenuItem>}
        {roles.showGeneralBell && <MenuItem icon={<IconBell size={16} />} onSelect={() => setTool('alerts')}>Alerts</MenuItem>}
        {roles.showTaskBell && <MenuItem icon={<IconListCheck size={16} />} onSelect={() => setTool('tasks')}>Tasks</MenuItem>}
        {hasLiveTool && <MenuSeparator />}
        {hasExportCenter && <MenuItem icon={<IconDownload size={16} />} onSelect={() => navigate(EXPORT_CENTER_PATH)}>Export center</MenuItem>}
        <MenuItem icon={<IconStar size={16} />} onSelect={() => setTool('favourites')}>Favourites</MenuItem>
      </Menu>
      {/* kept mounted so closing keeps the conversation; the key starts a new one for another user or scope */}
      {canAssist && <AiAssistantPanel key={`${user?.id}:${tenant}:${directorMode}:${selectedWhitelabel}`} open={tool === 'assistant'} onClose={close} />}
      {tool === 'alerts' && <NotificationDrawer category="general" onClose={close} />}
      {tool === 'tasks' && <NotificationDrawer category="task" onClose={close} />}
      {tool === 'favourites' && <FavouritesDrawer sections={sections} activeTo={activeTo} onClose={close} />}
    </>
  )
}
