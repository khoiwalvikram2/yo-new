import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconChevronDown } from '@tabler/icons-react'
import clsx from 'clsx'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { usePlatformWide } from '@/shared/core/platformScope'
import { BADGE_POLL_INTERVAL_MS } from '@/shared/services/badgePollInterval'
import { useBadgeStore } from '@/shared/services/badgeService'
import { pickLiveItem } from './liveItem'
import styles from './LivePill.module.css'

/** A poll answers every BADGE_POLL_INTERVAL_MS; after two missed ones the figures are no longer known. */
const BADGE_STALE_AFTER_MS = BADGE_POLL_INTERVAL_MS * 2

/** Re-reads the clock now and then, so a pill left on a dead connection notices its figures have gone stale. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), BADGE_POLL_INTERVAL_MS / 2)
    return () => clearInterval(id)
  }, [])
  return now
}

/**
 * The toolbar's glass capsule: the live thing that needs a person, a link to its page; a quiet "All clear" once
 * a poll has answered and nothing waits. Before the first answer, for agents (never polled), for users who can
 * open neither payments page, and for all whitelabels at once (the lists answer per whitelabel) it shows nothing,
 * because it knows nothing.
 */
export function LivePill() {
  const withdrawals = useBadgeStore((state) => state.withdrawals)
  const deposits = useBadgeStore((state) => state.deposits)
  const lastUpdated = useBadgeStore((state) => state.lastUpdated)
  const isAgent = useAuthStore((state) => state.isAgent())
  const permissions = useAuthStore((state) => state.permissions)
  const canSee = !isAgent && (hasPermissionWithNested(permissions ?? [], 'payments.deposits', 'view')
    || hasPermissionWithNested(permissions ?? [], 'payments.withdrawals', 'view'))
  // The pending lists answer per whitelabel: for all whitelabels at once they say 0, which is not "all clear".
  const platformWide = usePlatformWide()
  const now = useNow()
  const item = pickLiveItem({ withdrawals, deposits })
  if (!canSee || platformWide) return null
  // waiting for the first poll: hold the space, so the toolbar does not jump when the pill arrives
  if (lastUpdated === null) return <div className={styles.slot} aria-hidden="true" data-live-pill="pending" />
  // two polls missed: the figures are not known any more, so say nothing about them
  if (now - lastUpdated > BADGE_STALE_AFTER_MS) return <div className={styles.slot} aria-hidden="true" data-live-pill="stale" />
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
