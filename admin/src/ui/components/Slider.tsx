import { useId, type CSSProperties } from 'react'
import styles from './Slider.module.css'

export interface SliderProps {
  label: string
  value: number
  onChange: (value: number) => void
  /** @default 0 */
  min?: number
  /** @default 100 */
  max?: number
  /** @default 1 */
  step?: number
  /** How the value reads, on screen and to assistive tech. @default String */
  format?: (value: number) => string
}

/** A native range input: the filled part of the rail is drawn from the value. */
export function Slider({ label, value, onChange, min = 0, max = 100, step = 1, format = String }: SliderProps) {
  const id = useId()
  const shown = format(value)
  const fraction = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
  return (
    <div className={styles.slider}>
      <div className={styles.head}>
        <label className={styles.label} htmlFor={id}>
          {label}
        </label>
        <output className={styles.value} htmlFor={id}>
          {shown}
        </output>
      </div>
      <input
        id={id}
        className={styles.range}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={shown}
        style={{ '--pos': `${fraction * 100}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}
