import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { KitAudit } from './audit'
import styles from './KitPreviewPage.module.css'

const WIDTHS = [['Small phone', '360'], ['Phone', '390'], ['Tablet', '834'], ['Desktop', '1512']] as const
const THEMES = [['Light', 'light'], ['Dark', 'dark']] as const

export function KitFramePage() {
  const [params, setParams] = useSearchParams()
  const w = WIDTHS.some(([, v]) => v === params.get('w')) ? params.get('w')! : '1512'
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
  const [audit, setAudit] = useState<KitAudit | null>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    setAudit(null)
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.source === frameRef.current?.contentWindow && e.data?.type === 'kit-audit') setAudit(e.data.audit)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [w, theme])

  const pick = (key: string, value: string) => setParams({ w, theme, [key]: value })
  const group = (label: string, key: string, items: readonly (readonly [string, string])[], current: string) => (
    <div className={styles.switch} role="group" aria-label={label}>
      {items.map(([name, value]) => (
        <button key={value} type="button" className={styles.opt} aria-pressed={current === value} onClick={() => pick(key, value)}>{name}</button>
      ))}
    </div>
  )

  return (
    <main className={styles.frameWrap}>
      <div className={styles.bar}>
        {group('Device', 'w', WIDTHS, w)}
        {group('Theme', 'theme', THEMES, theme)}
      </div>
      <iframe ref={frameRef} title="Kit preview" className={styles.frame} width={w} height="900" src={`/kit-preview?audit=1&theme=${theme}`} />
      <pre id="kit-audit" className={styles.audit}>{audit ? JSON.stringify(audit) : ''}</pre>
    </main>
  )
}
