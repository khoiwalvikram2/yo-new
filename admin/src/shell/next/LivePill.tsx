import { Link } from 'react-router-dom'
import { IconChevronDown } from '@tabler/icons-react'
import clsx from 'clsx'
import { useBadgeStore } from '@/shared/services/badgeService'
import { pickLiveItem } from './liveItem'
import styles from './LivePill.module.css'

/** The toolbar's glass capsule: the live thing that needs a person, a link to its page; a quiet "All clear" otherwise. */
export function LivePill() {
  const withdrawals = useBadgeStore((state) => state.withdrawals)
  const deposits = useBadgeStore((state) => state.deposits)
  const item = pickLiveItem({ withdrawals, deposits })
  const body = (
    <>
      <span className={clsx(styles.dot, !item && styles.still)} aria-hidden="true" />
      <span className={styles.text}>{item ? <><b>{item.count}</b><span className={styles.long}> {item.label}</span></> : 'All clear'}</span>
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
