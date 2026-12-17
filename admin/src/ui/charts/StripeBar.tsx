import { useState, type CSSProperties, type PointerEvent } from 'react'
import clsx from 'clsx'
import styles from './StripeBar.module.css'

export interface StripeBarPart {
  name: string
  value: number
  /** Shown under the bar while the part or its legend button is pointed at or focused. */
  detail?: string
}

export interface StripeBarProps {
  label: string
  parts: readonly StripeBarPart[]
}

const tint = (i: number) => ({ '--c': `var(--cat-${(i % 4) + 1})` }) as CSSProperties

/** A stacked breakdown in the category colours with diagonal stripes, read through its legend. */
export function StripeBar({ label, parts }: StripeBarProps) {
  const [picked, setPicked] = useState<{ i: number; byKey: boolean } | null>(null)
  const total = parts.reduce((sum, p) => sum + p.value, 0)
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0)
  const point = (i: number) => () => setPicked({ i, byKey: false })
  const clear = () => setPicked(null)
  // A lifted finger also leaves; only a mouse leaving clears, so a tapped part stays readable.
  const leave = (e: PointerEvent) => e.pointerType === 'mouse' && clear()
  const detail = picked === null ? undefined : parts[picked.i]?.detail

  return (
    <div className={styles.root} role="group" aria-label={label}>
      <div className={styles.legend} onPointerLeave={leave}>
        {parts.map((p, i) => (
          <button
            key={p.name}
            type="button"
            className={clsx(styles.item, picked?.i === i && styles.on)}
            style={tint(i)}
            onPointerEnter={point(i)}
            onFocus={() => setPicked({ i, byKey: true })}
            onBlur={clear}
          >
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.name}>{p.name}</span> <span className={styles.pct}>{pct(p.value)}%</span>
          </button>
        ))}
      </div>
      <div className={styles.bar} role="img" aria-label={parts.map((p) => `${p.name} ${pct(p.value)} percent`).join(', ')} onPointerLeave={leave}>
        {parts.map((p, i) => (
          <span
            key={`${p.name}:${p.value}`}
            className={clsx(styles.part, picked !== null && picked.i !== i && styles.dim)}
            style={{ ...tint(i), flexGrow: pct(p.value) }}
            onPointerEnter={point(i)}
          />
        ))}
      </div>
      <p className={styles.detail} aria-hidden="true">{detail}</p>
      <span className={styles.say} aria-live="polite">{picked?.byKey ? detail : undefined}</span>
    </div>
  )
}
