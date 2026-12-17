import { useQuery } from '@apollo/client'
import { Link } from 'react-router-dom'
import { ADMIN_PAYMENT_PLAYER_CONTEXT } from '@/lib/graphql/paymentPlayerContext'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { initialsOf } from '@/ui/components/initials'
import { Section } from './RequestParts'
import styles from './detail.module.css'

export interface QueuePlayer {
  id: string
  name: string
  email: string | null
  phone: string | null
}

/** adminPaymentPlayerContext: null for a player the server does not know. */
export interface PaymentPlayerContext {
  userId: string
  balance: number | null
  deposited30d: number
  withdrawn30d: number
  /** Unsettled sports, casino and matka bets. */
  openBets: number
  /** ISO date, or null. */
  joinedAt: string | null
}

/** Balance, 30 days of deposits and withdrawals, open bets and "Player since": read when the request opens. Any
 *  failure leaves the tiles out; the player's name and profile link stay. */
function PlayerContextTiles({ userId }: { userId: string }) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()
  const { formatDateTime } = useFormatDate()
  const { data, error } = useQuery<{ adminPaymentPlayerContext: PaymentPlayerContext | null }>(ADMIN_PAYMENT_PLAYER_CONTEXT, {
    variables: { userId },
    fetchPolicy: 'cache-and-network',
  })
  const context = data?.adminPaymentPlayerContext
  if (error || !context) return null
  const money = (value: number) => formatAmount(convertFromWhitelabelCurrency(value))
  const tiles: [string, string][] = [
    ['Balance', context.balance === null ? '—' : money(context.balance)],
    ['Deposited · 30 d', money(context.deposited30d)],
    ['Withdrawn · 30 d', money(context.withdrawn30d)],
    ['Open bets', context.openBets.toLocaleString('en-US')],
  ]
  return (
    <>
      <div className={styles.ctx}>
        {tiles.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}
      </div>
      {context.joinedAt ? <div className={styles.since}>Player since {formatDateTime(context.joinedAt, 'MMM yyyy')}</div> : null}
    </>
  )
}

export function PlayerSection({ user }: { user: QueuePlayer | null }) {
  const name = user?.name || 'N/A'
  const who = (
    <>
      <span className={styles.avatar} aria-hidden="true">{initialsOf(name, '?')}</span>
      <span><b>{name}</b><em>{user?.phone || user?.email || 'No contact info'}</em></span>
    </>
  )
  return (
    <Section title="Player">
      {user?.id ? (
        <Link className={styles.who} to={`/players/profile/${user.id}`} aria-label={`Open ${name}'s profile`}>
          {who}<span className={styles.chev} aria-hidden="true">›</span>
        </Link>
      ) : <div className={styles.who}>{who}</div>}
      {user?.id ? <PlayerContextTiles key={user.id} userId={user.id} /> : null}
    </Section>
  )
}
