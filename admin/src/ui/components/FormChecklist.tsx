import { IconCheck } from '@tabler/icons-react'
import clsx from 'clsx'
import styles from './FormChecklist.module.css'

export interface FormChecklistItem {
  label: string
  done: boolean
  onJump: () => void
}

export interface FormChecklistProps {
  title: string
  items: readonly FormChecklistItem[]
}

/** Progress through a form's required parts. A list from 1024px; below that, a one-line summary. */
export function FormChecklist({ title, items }: FormChecklistProps) {
  const done = items.filter((item) => item.done).length
  const share = items.length === 0 ? 0 : (done / items.length) * 100
  return (
    <aside className={styles.side} aria-label={title}>
      <p className={styles.summary}>
        <span className={styles.progress} aria-hidden="true">
          <span className={styles.fill} style={{ width: `${share}%` }} />
        </span>
        <span>{`${done} of ${items.length} done`}</span>
      </p>
      <div className={styles.list}>
        <h3 className={styles.title}>{title}</h3>
        <ul className={styles.items}>
          {items.map((item) => (
            <li key={item.label}>
              {item.done ? (
                <span className={clsx(styles.todo, styles.done)}>
                  <span className={styles.ring}><IconCheck size={12} stroke={2.6} aria-hidden="true" /></span>
                  {item.label}
                </span>
              ) : (
                <button type="button" className={styles.todo} onClick={item.onJump}>
                  <span className={styles.ring} aria-hidden="true" />
                  {item.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  )
}
