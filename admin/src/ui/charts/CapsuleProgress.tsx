import { useRef, useState } from 'react'
import { usePhonePresentation } from '../components/usePhonePresentation'
import { ChartTip } from './ChartTip'
import { clamp, useWidth } from './useChartNav'
import styles from './CapsuleProgress.module.css'

export interface CapsuleProgressProps {
  label: string
  value: number
  total: number
  /** @default 26, 22 on phones */
  capsules?: number
}

/** Progress as a row of capsules, the done share in indigo. Pointing at it shows "value of total". */
export function CapsuleProgress({ label, value, total, capsules }: CapsuleProgressProps) {
  const ref = useRef<HTMLDivElement>(null)
  const width = useWidth(ref)
  const phone = usePhonePresentation()
  const [pointed, setPointed] = useState(false)
  const count = capsules ?? (phone ? 22 : 26)
  const share = total > 0 ? clamp(value / total, 0, 1) : 0
  const filled = Math.round(count * share)
  const x = clamp(((filled - 0.5) * width) / count, 64, width - 64)

  return (
    <div ref={ref} className={styles.wrap} onPointerEnter={() => setPointed(true)} onPointerDown={() => setPointed(true)} onPointerLeave={() => setPointed(false)}>
      <div className={styles.bar} role="img" aria-label={`${Math.round(share * 100)} percent: ${label}`} style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className={i < filled ? styles.on : undefined} style={{ animationDelay: `${200 + i * 22}ms` }} />
        ))}
      </div>
      <ChartTip x={x} y={0}>{pointed && filled > 0 ? `${value} of ${total}` : null}</ChartTip>
    </div>
  )
}
