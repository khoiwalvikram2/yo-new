import { IconSettings, IconX } from '@tabler/icons-react'
import { Button } from '@/ui/components/Button'
import { strokeFor } from '@/ui/components/icons'
import styles from '../ManagementPage.module.css'

interface MultiActionsProps {
  selectedCount: number
  onUpdate: () => void
  onClear: () => void
}

export function MultiActions({ selectedCount, onUpdate, onClear }: MultiActionsProps) {
  if (selectedCount <= 0) return null

  return (
    <div className={styles.multiActions}>
      <span className={styles.selectedCount}>{selectedCount} selected</span>
      <Button
        variant="primary"
        icon={<IconSettings size={14} stroke={strokeFor(14)} />}
        onClick={onUpdate}
      >
        Update Settings
      </Button>
      <Button icon={<IconX size={14} stroke={strokeFor(14)} />} onClick={onClear}>
        Clear
      </Button>
    </div>
  )
}
