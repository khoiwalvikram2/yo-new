import { useEffect, useRef, useState, type ReactNode } from 'react'
import { countFrame } from './countFrame'
import styles from './CountUp.module.css'

export interface CountUpProps {
  value: number
  format: (v: number) => ReactNode
  /** Length of a count in ms. @default 500 */
  duration?: number
  /** A small label, such as "+₹4,200", that rises from the number once each time the value changes. */
  bump?: string
}

const stillMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** A number that counts from its previous value to the new one (from zero when it first shows). Instant under reduced motion. */
export function CountUp({ value, format, duration = 500, bump }: CountUpProps) {
  const still = stillMotion()
  const [shown, setShown] = useState(0)
  const at = useRef(0)
  const [last, setLast] = useState(value)
  const [bumps, setBumps] = useState(0)
  if (last !== value) {
    setLast(value)
    if (bump) setBumps((n) => n + 1)
  }

  useEffect(() => {
    const from = at.current
    if (stillMotion() || from === value) {
      at.current = value
      setShown(value)
      return
    }
    let start: number | null = null
    let frame = requestAnimationFrame(function step(now) {
      start ??= now
      at.current = countFrame(from, value, now - start, duration)
      setShown(at.current)
      if (now - start < duration) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [value, duration])

  return (
    <span className={styles.count}>
      {format(still ? value : shown)}
      {bumps > 0 && !still ? (
        <span key={bumps} className={styles.bump} aria-hidden="true">
          {bump}
        </span>
      ) : null}
    </span>
  )
}
