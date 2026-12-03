import type { ReactNode } from 'react'
import styles from './KitPreviewPage.module.css'

export interface KitSectionMeta {
  id: string
  title: string
  order: number
}

export function KitSection({ id, title, note, children }: { id: string; title: string; note: string; children: ReactNode }) {
  return (
    <section id={id} className={styles.card} aria-labelledby={`${id}-title`}>
      <header className={styles.head}>
        <h2 id={`${id}-title`} className={styles.title}>{title}</h2>
        <p className={styles.note}>{note}</p>
      </header>
      <div className={styles.body}>{children}</div>
    </section>
  )
}
