import { AgeBar } from '../../../ui/components/AgeBar'
import { Disclosure } from '../../../ui/components/Disclosure'
import { Money } from '../../../ui/components/Money'
import { KitSection, type KitSectionMeta } from '../KitSection'
import styles from '../KitPreviewPage.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'parts', title: 'Money, age and disclosure', order: 90 }

const AGES = [
  { label: 'Fresh (11 of 60)', minutes: 11 },
  { label: 'Warm (30 of 60)', minutes: 30 },
  { label: 'Hot (48 of 60)', minutes: 48 },
  { label: 'Overdue (95 of 60)', minutes: 95 },
]

export default function PartsSection() {
  return (
    <KitSection id={meta.id} title={meta.title} note="Currency-aware amounts, a thin age bar and a disclosure button.">
      <div className={styles.row}>
        <span className={styles.label}>Indian, short</span>
        <Money value={1240900} short />
        <Money value={25000000} short />
        <Money value={86500} short />
        <Money value={-1840000} short />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Indian, full</span>
        <Money value={120000} />
        <Money value={-1840000} />
        <Money value={1250.5} decimals={2} />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Western, short</span>
        <Money value={1250000} symbol="$" units="western" short />
        <Money value={3400000000} symbol="$" units="western" short />
        <Money value={-1250000} symbol="$" units="western" short />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Western, full</span>
        <Money value={1250000} symbol="$" units="western" />
        <Money value={1250.5} symbol="$" units="western" decimals={2} />
        <Money value={-450} symbol="$" units="western" />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Age bar</span>
        {AGES.map((a) => (
          <div key={a.label} style={{ display: 'flex', flexDirection: 'column' }}>
            <span>{a.label}</span>
            <AgeBar minutes={a.minutes} />
          </div>
        ))}
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Disclosure</span>
        <Disclosure title="Closed" summary="3 notes">Notes appear here.</Disclosure>
        <Disclosure title="Open" summary="3 notes" defaultOpen>Notes appear here, as long running text that wraps onto more than one line when the screen is narrow.</Disclosure>
      </div>
    </KitSection>
  )
}
