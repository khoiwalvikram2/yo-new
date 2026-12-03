import { useEffect, type ComponentType } from 'react'
import { useSearchParams } from 'react-router-dom'
import { auditPage } from './audit'
import type { KitSectionMeta } from './KitSection'
import styles from './KitPreviewPage.module.css'

interface Entry {
  meta: KitSectionMeta
  Component: ComponentType
}

/* eslint-disable-next-line react-refresh/only-export-components */
export function sortSections(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => a.meta.order - b.meta.order)
}

const modules = import.meta.glob<{ meta: KitSectionMeta; default: ComponentType }>('./sections/*Section.tsx', { eager: true })
const sections = sortSections(Object.values(modules).map((m) => ({ meta: m.meta, Component: m.default })))

const settled = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))

export function KitPreviewPage() {
  const [params] = useSearchParams()
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
  const audit = params.get('audit') === '1'

  useEffect(() => {
    const root = document.documentElement
    const before = root.getAttribute('data-theme')
    root.setAttribute('data-theme', theme)
    return () => {
      if (before === null) root.removeAttribute('data-theme')
      else root.setAttribute('data-theme', before)
    }
  }, [theme])

  useEffect(() => {
    if (!audit) return
    let live = true
    void (async () => {
      await document.fonts?.ready
      await settled()
      if (!live) return
      const min = window.matchMedia('(max-width: 1023px), (pointer: coarse)').matches ? 44 : 32
      window.parent.postMessage({ type: 'kit-audit', audit: auditPage(document.body, min) }, window.location.origin)
    })()
    return () => { live = false }
  }, [audit])

  return (
    <main className={styles.page}>
      {sections.map(({ meta, Component }) => <Component key={meta.id} />)}
    </main>
  )
}
