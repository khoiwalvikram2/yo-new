import { useId, type ReactNode } from 'react'
import clsx from 'clsx'
import { CopyButton } from '@/ui/components/CopyButton'
import { StatusPill } from '@/ui/components/StatusPill'
import { toast } from '@/ui/components/toast'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON } from '@/ui/duotone/meanings'
import { RequestAmount } from '../components/queueCells'
import styles from './detail.module.css'

/** The request's head (pay.js head()): the one 48px icon tile, "Withdrawal · #id", the amount with its status, and
 *  when it was asked and how long it has waited, or who reviewed it. */
export function RequestHead({ kind, id, amount, currency, status, statusLabel, meta }: {
  kind: 'wd' | 'dep'
  id: string
  amount: number
  currency: string
  status: string
  statusLabel: string
  meta: string
}) {
  return (
    <div className={styles.head}>
      <span className={styles.headIcon} aria-hidden="true"><DuoIcon name={DASH_ICON[kind]} size={26} /></span>
      <div className={styles.kind}>{kind === 'wd' ? 'Withdrawal' : 'Deposit'} · #{id}</div>
      <div className={styles.amountRow}>
        <span className={styles.amount}><RequestAmount amount={amount} currency={currency} /></span>
        <StatusPill status={status} icon={null}>{statusLabel}</StatusPill>
      </div>
      <div className={styles.meta}>{meta}</div>
    </div>
  )
}

/** A section of the request: a quiet head without an icon (owner 2026-12-17), an optional note and action beside it. */
export function Section({ title, sub, aside, children }: { title: string; sub?: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section className={styles.sec} aria-labelledby={id}>
      <h3 className={styles.sh}>
        <span id={id}>{title}</span>
        {sub ? <span className={styles.shSub}>{sub}</span> : null}
        {aside ? <><span className={styles.grow} />{aside}</> : null}
      </h3>
      {children}
    </section>
  )
}

export function Slip({ children }: { children: ReactNode }) {
  return <div className={styles.slip}>{children}</div>
}

/** One label and value of the slip, with its copy button (the Solar copy icon) when `copy` is given. */
export function SlipRow({ label, value, copy, mono }: { label: string; value: ReactNode; copy?: string | null; mono?: boolean }) {
  return (
    <div className={styles.kv}>
      <span>{label}</span>
      <b className={clsx(mono && styles.mono)}>{value}</b>
      {copy ? <CopyField value={copy} label={label} /> : <i />}
    </div>
  )
}

export function CopyField({ value, label }: { value: string; label: string }) {
  return (
    <CopyButton className={styles.copy} size="sm" value={value} label={`Copy ${label}`} copiedLabel={`${label} copied`} errorLabel="Failed to copy"
      icon={<DuoIcon name={DASH_ICON.copy} size={17} />} />
  )
}

/** "Copy all": every payment detail in one go, one per line. */
export function CopyAll({ value }: { value: string }) {
  const copy = () => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (!clipboard) { toast({ message: 'Failed to copy', tone: 'error' }); return }
    clipboard.writeText(value).then(
      () => toast({ message: 'Copied all the payment details', tone: 'ok' }),
      () => toast({ message: 'Failed to copy', tone: 'error' }),
    )
  }
  return <button type="button" className={styles.link} onClick={copy}>Copy all</button>
}

/** A warning in the request (a deleted account, a UTR used before), with the warn icon. */
export function Callout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.callout} role="note">
      <DuoIcon name={DASH_ICON.warn} size={18} />
      <span>{children}</span>
    </div>
  )
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className={styles.hint}>{children}</p>
}

export function NoteSection({ note, pending }: { note: string | null | undefined; pending: boolean }) {
  if (!note) return null
  return <Section title={pending ? 'Player’s note' : 'Note'}><div className={styles.note}>{note}</div></Section>
}

export function Timeline({ items }: { items: readonly { key: string; title: string; sub: string }[] }) {
  return (
    <Section title="History">
      <ol className={styles.tl}>
        {items.map((item) => <li key={item.key}><b>{item.title}</b><span>{item.sub}</span></li>)}
      </ol>
    </Section>
  )
}
