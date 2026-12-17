import { DuoIcon } from './DuoIcon'
import type { SolarName } from './solarData'
import styles from './Watermark.module.css'

/** A large faint icon in a small tile's bottom-right corner (the owner's pick of 2026-12-16: tiles only, none on a
 *  phone). The tile must be `position: relative; isolation: isolate; overflow: hidden`. */
export function Watermark({ name }: { name: SolarName }) {
  return (
    <span className={styles.wm} aria-hidden="true">
      <DuoIcon name={name} size="100%" />
    </span>
  )
}
