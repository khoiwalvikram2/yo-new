import { Link } from 'react-router-dom'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { AgeBar, ageLevel } from '@/ui/components/AgeBar'
import { Money } from '@/ui/components/Money'
import { amountDecimals, formatWaiting, moneyUnits, WAITING_TARGET_MINUTES, waitingMinutes } from '../queueModel'
import styles from './RequestQueue.module.css'

/* The cells the Withdrawals and Deposits queues share: one primary line each, at most one secondary line. */

interface QueuePlayer {
  id?: string | null
  name?: string | null
  email?: string | null
  phone?: string | null
}

/** The player's name in ink (a link to the profile when the row has a player id), then the phone or email. */
export function PlayerCell({ user }: { user?: QueuePlayer | null }) {
  const name = user?.name || 'N/A'
  const contact = user?.phone || user?.email || ''
  return (
    <span className={styles.stack}>
      {user?.id ? (
        <Link className={styles.name} to={`/players/profile/${user.id}`}>
          {name}
        </Link>
      ) : (
        <span className={styles.name}>{name}</span>
      )}
      {contact ? <span className={styles.secondary}>{contact}</span> : null}
    </span>
  )
}

/** The request's amount in its own currency, with paise only when it has some. */
export function RequestAmount({ amount, currency }: { amount: number; currency?: string | null }) {
  const { getCurrencySymbol } = useCurrency()
  return (
    <Money
      value={amount}
      symbol={getCurrencySymbol(currency ?? undefined)}
      units={moneyUnits(currency)}
      decimals={amountDecimals(amount)}
    />
  )
}

/** How long a pending request has waited, warming toward the hour with a bar under it; red once it is late. */
export function WaitingAge({ createdAt, now }: { createdAt: string; now: number }) {
  const minutes = waitingMinutes(createdAt, now)
  const hot = ageLevel(minutes, WAITING_TARGET_MINUTES) === 'hot'
  return (
    <span className={styles.waiting}>
      <span className={hot ? styles.late : undefined}>{formatWaiting(minutes)}</span>
      <AgeBar minutes={minutes} target={WAITING_TARGET_MINUTES} />
    </span>
  )
}
