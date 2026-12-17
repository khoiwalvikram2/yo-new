import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent } from 'react'
import clsx from 'clsx'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import styles from './detail.module.css'

type Tone = 'primary' | 'second' | 'ghost' | 'danger'

/** The action bar's buttons (pay.css .btn): one primary, a quiet second, Reject as a red ghost on the left. */
export const ActionButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { tone: Tone }>(
  function ActionButton({ tone, className, type = 'button', ...rest }, ref) {
    return <button ref={ref} type={type} className={clsx(styles.btn, styles[tone], className)} {...rest} />
  },
)

/** Pushes what follows to the right of the bar. */
export function Grow() {
  return <span className={styles.grow} />
}

/** A role that may only look: one line instead of the bar. */
export function ViewOnlyNote({ verb }: { verb: string }) {
  return <p className={styles.footNote}>You can see requests here, not {verb} them.</p>
}

export function FootNote({ children }: { children: string }) {
  return <p className={styles.footNote}>{children}</p>
}

export interface ConfirmAnswer {
  remark: string
  kind: string
}

export interface ConfirmProps {
  title: string
  sub: string
  /** An either-or above the chips, e.g. Payout failed | Cancel request. */
  choice?: { label: string; options: readonly { value: string; label: string }[]; initial: string }
  /** Quick reasons; picking one fills the field. */
  chips?: readonly string[]
  /** The note field; `required` keeps the go button off until it has text. */
  field?: { placeholder: string; required?: boolean }
  goLabel: string
  tone: 'primary' | 'second' | 'danger'
  busy?: boolean
  error?: string | null
  onBack: () => void
  onGo: (answer: ConfirmAnswer) => void
}

/** A confirm that opens in place of the action bar (never a second dialog): title, one line, an optional choice,
 *  reason chips and a field; Back on the left, the go button on the right. Escape goes back. */
export function Confirm({ title, sub, choice, chips, field, goLabel, tone, busy, error, onBack, onGo }: ConfirmProps) {
  const [remark, setRemark] = useState('')
  const [kind, setKind] = useState(choice?.initial ?? '')
  const input = useRef<HTMLInputElement>(null)
  const go = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  useEffect(() => { (input.current ?? go.current)?.focus() }, [])
  const blocked = Boolean(field?.required) && !remark.trim()
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onBack()
  }
  return (
    <div className={styles.confirm} role="group" aria-labelledby={titleId} onKeyDown={onKeyDown}>
      <p id={titleId} className={styles.confirmTitle}>{title}</p>
      <p className={styles.confirmSub}>{sub}</p>
      {choice ? <SegmentedControl className={styles.choice} size="sm" label={choice.label} value={kind} options={choice.options} onChange={setKind} /> : null}
      {chips?.length ? (
        <div className={styles.chips} role="group" aria-label="Reasons">
          {chips.map((chip) => (
            <button key={chip} type="button" className={styles.chip} aria-pressed={remark === chip} onClick={() => setRemark(chip)}>{chip}</button>
          ))}
        </div>
      ) : null}
      {field ? (
        <input ref={input} className={styles.input} aria-label={field.placeholder} placeholder={field.placeholder} value={remark} maxLength={500}
          onChange={(event) => setRemark(event.target.value)} />
      ) : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <div className={styles.confirmBar}>
        <ActionButton tone="ghost" onClick={onBack} disabled={busy}>Back</ActionButton>
        <Grow />
        <ActionButton ref={go} tone={tone} disabled={blocked || busy} aria-busy={busy || undefined}
          onClick={() => onGo({ remark: remark.trim(), kind })}>
          {goLabel}
        </ActionButton>
      </div>
    </div>
  )
}
