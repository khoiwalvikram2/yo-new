import { useEffect, useState } from 'react'
import { contrastRatio, flatten, parseColor } from '../../../ui/styles/contrast'
import { KitSection, type KitSectionMeta } from '../KitSection'
import styles from '../KitPreviewPage.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'foundations', title: 'Foundations', order: 10 }

/** Text roles, each measured on the surface it sits on. */
const ROLES = [
  ['--ink', '--surf'], ['--ink-2', '--surf'], ['--ink-3', '--surf'], ['--ink-4', '--surf'],
  ['--acc-ink', '--surf'], ['--ok', '--surf'], ['--warn', '--surf'], ['--neg-ink', '--surf'], ['--prog', '--surf'],
  ['--prime-on', '--prime'], ['--acc-on', '--acc'],
] as const
const TYPES = ['title', 'head', 'body', 'sec', 'cap'] as const
const SPACES = [1, 2, 3, 4, 5, 6] as const
const RADII = ['ctl', 'row', 'card', 'panel', 'sheet', 'pill'] as const
const SURFACES = ['app', 'surf', 'field'] as const

type Read = (name: string) => string

function ratio(read: Read, fg: string, bg: string): string {
  try {
    const back = parseColor(read(bg))
    const flat = flatten(parseColor(read(fg)), back)
    return contrastRatio(flat, back).toFixed(2)
  } catch {
    return 'n/a'
  }
}

export default function FoundationsSection() {
  const [read, setRead] = useState<Read>(() => () => '')
  useEffect(() => {
    const s = getComputedStyle(document.documentElement)
    setRead(() => (name: string) => s.getPropertyValue(name).trim())
  }, [])

  return (
    <KitSection id={meta.id} title={meta.title} note="Colour roles with measured contrast, type, spacing, radii and surfaces.">
      <div className={styles.row}>
        <span className={styles.label}>Colour roles</span>
        {ROLES.map(([fg, bg]) => (
          <span key={fg} className={styles.swatch} style={{ background: `var(${bg})`, color: `var(${fg})`, border: '1px solid var(--line-2)' }}>
            <span className={styles.swatchName}>{fg}</span>
            <span>{ratio(read, fg, bg)}:1 on {bg}</span>
          </span>
        ))}
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Type</span>
        {TYPES.map((t) => (
          <p key={t} className={styles.sample} style={{ fontSize: `var(--t-${t})`, lineHeight: `var(--l-${t})` }}>{t} {read(`--t-${t}`)}</p>
        ))}
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Spacing</span>
        {SPACES.map((n) => (
          <span key={n} className={styles.space} style={{ width: `var(--sp-${n})` }} title={`--sp-${n} ${read(`--sp-${n}`)}`} />
        ))}
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Radii</span>
        {RADII.map((r) => (
          <span key={r} className={styles.radius} style={{ borderRadius: `var(--r-${r})` }} title={`--r-${r} ${read(`--r-${r}`)}`} />
        ))}
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Surfaces</span>
        {SURFACES.map((s) => <span key={s} className={styles.surface} style={{ background: `var(--${s})` }}>--{s}</span>)}
      </div>
    </KitSection>
  )
}
