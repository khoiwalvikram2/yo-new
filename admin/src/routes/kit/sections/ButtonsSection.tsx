import { IconDownload, IconPlus } from '@tabler/icons-react'
import { Button, type ButtonSize, type ButtonVariant } from '../../../ui/components/Button'
import { IconButton } from '../../../ui/components/IconButton'
import { KitSection, type KitSectionMeta } from '../KitSection'
import styles from '../KitPreviewPage.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'buttons', title: 'Buttons', order: 20 }

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'link', 'pill', 'danger', 'dangerSolid']
const SIZES: ButtonSize[] = ['xs', 'sm', 'md', 'lg']
const LONG = 'Export the complete quarterly report now' // 40 characters

export default function ButtonsSection() {
  return (
    <KitSection id={meta.id} title={meta.title} note="Capsules in every variant and size, with pressed, disabled, loading, icon and long-label states.">
      {VARIANTS.map((v) => (
        <div key={v} className={styles.row}>
          <span className={styles.label}>{v}</span>
          {SIZES.map((s) => <Button key={s} variant={v} size={s}>{s}</Button>)}
        </div>
      ))}
      <div className={styles.row}>
        <span className={styles.label}>Pressed</span>
        <Button variant="pill" aria-pressed="true">Pressed</Button>
        <Button variant="pill" aria-pressed="false">Not pressed</Button>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Disabled</span>
        <Button variant="primary" aria-disabled>Primary</Button>
        <Button aria-disabled>Secondary</Button>
        <Button variant="dangerSolid" aria-disabled>Delete</Button>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Loading</span>
        <Button variant="primary" loading>Saving</Button>
        <Button loading>Saving</Button>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Icon</span>
        <Button variant="primary" icon={<IconPlus size={16} />}>Add</Button>
        <Button icon={<IconDownload size={16} />}>Export</Button>
        <IconButton label="Add" icon={<IconPlus size={18} />} />
        <IconButton label="Export, small" icon={<IconDownload size={18} />} size="sm" />
        <IconButton label="Export, bordered" icon={<IconDownload size={18} />} variant="bordered" />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>40 characters</span>
        <div style={{ width: 160, display: 'flex' }}>
          <Button variant="primary">{LONG}</Button>
        </div>
      </div>
    </KitSection>
  )
}
