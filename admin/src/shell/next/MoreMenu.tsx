import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconBell, IconDots, IconDownload, IconListCheck, IconSparkles, IconStar } from '@tabler/icons-react'
import { useAuthStore } from '@/shared/core/authStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useSidebarStore } from '@/state/sidebarStore'
import { AiAssistantPanel } from '@/modules/aiAssistant/AiAssistantPanel'
import { Drawer } from '@/ui/components/Drawer'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { Menu, MenuItem, MenuSeparator } from '@/ui/components/Menu'
import { NotificationList } from '../topbar/NotificationList'
import { useNotificationBell } from '../topbar/useNotificationBell'
import { useTopbarRoles } from '../topbar/useTopbarRoles'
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

function labelOf(path: string): string {
  const last = path.split('/').filter(Boolean).pop() ?? path
  return last.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

function FavouritesDrawer({ onClose }: { onClose: () => void }) {
  const favorites = useSidebarStore((state) => state.favorites)
  return (
    <Drawer open onOpenChange={(open) => { if (!open) onClose() }} title="Favourites" sub="Saved pages">
      {favorites.length === 0
        ? <EmptyState title="No saved pages yet" description="Save a page from the sidebar to reach it from any screen." />
        : <ul className={styles.favs}>{favorites.map((path) => (
          <li key={path}><Link to={path} className={styles.fav} onClick={onClose}>{labelOf(path)}</Link></li>
        ))}</ul>}
    </Drawer>
  )
}

/** The round "…" at the toolbar's right: the shell's tools. The page's own actions sit beside it in the toolbar. */
export function MoreMenu({ extra }: { extra?: ReactNode }) {
  const navigate = useNavigate()
  const roles = useTopbarRoles()
  const user = useAuthStore((state) => state.user)
  const isAgent = useAuthStore((state) => state.isAgent())
  const [tool, setTool] = useState<Tool | null>(null)
  const close = () => setTool(null)
  const canAssist = Boolean(user) && !isAgent
  return (
    <>
      <Menu trigger={<IconButton className={styles.more} label="More actions" icon={<IconDots size={20} stroke={2.4} />} />}>
        {extra}
        {canAssist && <MenuItem icon={<IconSparkles size={16} />} onSelect={() => setTool('assistant')}>Assistant</MenuItem>}
        {roles.showGeneralBell && <MenuItem icon={<IconBell size={16} />} onSelect={() => setTool('alerts')}>Alerts</MenuItem>}
        {roles.showTaskBell && <MenuItem icon={<IconListCheck size={16} />} onSelect={() => setTool('tasks')}>Tasks</MenuItem>}
        <MenuSeparator />
        <MenuItem icon={<IconDownload size={16} />} onSelect={() => navigate(EXPORT_CENTER_PATH)}>Export Center</MenuItem>
        <MenuItem icon={<IconStar size={16} />} onSelect={() => setTool('favourites')}>Favourites</MenuItem>
      </Menu>
      {tool === 'assistant' && <AiAssistantPanel open onClose={close} />}
      {tool === 'alerts' && <NotificationDrawer category="general" onClose={close} />}
      {tool === 'tasks' && <NotificationDrawer category="task" onClose={close} />}
      {tool === 'favourites' && <FavouritesDrawer onClose={close} />}
    </>
  )
}
