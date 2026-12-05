import { Link } from 'react-router-dom'
import { IconChevronDown } from '@tabler/icons-react'
import clsx from 'clsx'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useBadgeStore } from '@/shared/services/badgeService'
import { pickLiveItem } from './liveItem'
import styles from './LivePill.module.css'

/**
 * The toolbar's glass capsule: the live thing that needs a person, a link to its page; a quiet "All clear" once
 * a poll has answered and nothing waits. Before the first answer, for agents (never polled) and for users who
 * can open neither payments page it shows nothing, because it knows nothing.
 */
export function LivePill() {
  const withdrawals = useBadgeStore((state) => state.withdrawals)
  const deposits = useBadgeStore((state) => state.deposits)
  const lastUpdated = useBadgeStore((state) => state.lastUpdated)
  const isAgent = useAuthStore((state) => state.isAgent())
  const permissions = useAuthStore((state) => state.permissions)
  const canSee = !isAgent && (hasPermissionWithNested(permissions ?? [], 'payments.deposits', 'view')
    || hasPermissionWithNested(permissions ?? [], 'payments.withdrawals', 'view'))
  const item = pickLiveItem({ withdrawals, deposits })
  if (!canSee || lastUpdated === null) return null
  const body = (
    <>
      <span className={clsx(styles.dot, !item && styles.still)} aria-hidden="true" />
      <span className={styles.text}>{item ? <><b>{item.count}</b><span className={styles.long}> {item.label}</span><span className={styles.short}> {item.short}</span></> : 'All clear'}</span>
      {item ? <IconChevronDown className={styles.chev} size={14} stroke={2} aria-hidden="true" /> : null}
    </>
  )
  return (
    <div className={styles.slot}>
      {item
        ? <Link to={item.to} className={styles.pill} aria-label={`Live: ${item.text}`}>{body}</Link>
        : <div className={styles.pill} role="status">{body}</div>}
    </div>
  )
}
