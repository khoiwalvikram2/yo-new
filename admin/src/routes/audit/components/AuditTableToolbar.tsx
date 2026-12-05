import { IconRefresh, IconSettings, IconPrinter } from '@tabler/icons-react'
import { MenuItem } from '@/ui/components/Menu'

interface AuditTableMenuItemsProps {
  onOpenColumnSettings: () => void
  onPrint: () => void
  onRefresh: () => void
}

/** The events table's own actions, as items of the page's "…" menu (the toolbar's, in the shell). */
export function AuditTableMenuItems({ onOpenColumnSettings, onPrint, onRefresh }: AuditTableMenuItemsProps) {
  return <>
    <MenuItem icon={<IconSettings size={16} />} onSelect={onOpenColumnSettings}>Column Settings</MenuItem>
    <MenuItem icon={<IconPrinter size={16} />} onSelect={onPrint}>Print Table</MenuItem>
    <MenuItem icon={<IconRefresh size={16} />} onSelect={onRefresh}>Refresh</MenuItem>
  </>
}
