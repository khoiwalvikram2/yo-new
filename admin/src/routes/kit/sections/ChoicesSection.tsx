import { useState } from 'react'
import { Checkbox } from '../../../ui/components/Checkbox'
import { CheckboxGroup } from '../../../ui/components/CheckboxGroup'
import { RadioGroup } from '../../../ui/components/RadioGroup'
import { RadioCards } from '../../../ui/components/RadioCards'
import { SegmentedControl } from '../../../ui/components/SegmentedControl'
import { Slider } from '../../../ui/components/Slider'
import { Switch } from '../../../ui/components/Switch'
import { KitSection, type KitSectionMeta } from '../KitSection'
import styles from '../KitPreviewPage.module.css'
import own from './ChoicesSection.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'choices', title: 'Choices', order: 40 }

const NOTICES = [
  { id: 'deposits', label: 'Deposit alerts' },
  { id: 'withdrawals', label: 'Withdrawal alerts' },
  { id: 'reports', label: 'Weekly report' },
] as const
const PERIODS = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
] as const
const SCHEMES = [
  { value: 'sharing', label: 'Sharing', description: 'Players pay in and out in the app.' },
  { value: 'credit', label: 'Credit', description: 'The agent moves chips for its players.' },
  { value: 'commission', label: 'Commission', description: 'Earns on its players’ play.', disabled: true },
]
const DOMAINS = [
  { value: 'sports', label: 'Sports' },
  { value: 'casino', label: 'Casino' },
  { value: 'matka', label: 'Matka', description: 'Not on this site', disabled: true },
]
const METHODS = [
  { value: 'card', title: 'Card', description: 'Pays at once' },
  { value: 'bank', title: 'Bank transfer', description: 'Pays in a day' },
  { value: 'wallet', title: 'Wallet', description: 'Pays in minutes' },
] as const

export default function ChoicesSection() {
  const [checked, setChecked] = useState(true)
  const [mixed, setMixed] = useState(true)
  const [off, setOff] = useState(false)
  const [role, setRole] = useState('agent')
  const [method, setMethod] = useState<(typeof METHODS)[number]['value']>('card')
  const [scheme, setScheme] = useState('sharing')
  const [domains, setDomains] = useState<string[]>(['sports'])
  const [on, setOn] = useState<Record<string, boolean>>({ deposits: true, withdrawals: false, reports: true })
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['value']>('week')
  const [limit, setLimit] = useState(60)

  return (
    <KitSection id={meta.id} title={meta.title} note="Checkbox, radio, radio cards, choice cards, switches, segmented control and slider.">
      <div className={styles.row}>
        <span className={styles.label}>Checkbox</span>
        <Checkbox label="Checked" checked={checked} onChange={setChecked} />
        <Checkbox label="Mixed" checked={false} indeterminate={mixed} onChange={() => setMixed((m) => !m)} />
        <Checkbox label="Off" checked={off} onChange={setOff} />
        <Checkbox label="Disabled" checked={false} onChange={() => {}} disabled />
        <Checkbox label="Disabled, checked" checked onChange={() => {}} disabled />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Radio</span>
        <RadioGroup
          label="Role"
          options={[
            { value: 'agent', label: 'Agent' },
            { value: 'admin', label: 'Admin' },
            { value: 'viewer', label: 'Viewer', disabled: true },
          ]}
          value={role}
          onChange={setRole}
        />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Radio cards</span>
        <div className={own.wide}>
          <RadioCards label="Payment type" options={METHODS} value={method} onChange={setMethod} />
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Choice cards</span>
        <div className={own.wide}>
          <RadioGroup label="Scheme" variant="cards" options={SCHEMES} value={scheme} onChange={setScheme} />
        </div>
        <div className={own.wide}>
          <CheckboxGroup label="Allowed domains" variant="cards" orientation="horizontal" options={DOMAINS} value={domains} onChange={setDomains} />
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Switches</span>
        <div className={own.list}>
          {NOTICES.map((n) => (
            <Switch
              key={n.id}
              className={own.row}
              label={n.label}
              checked={on[n.id]}
              onChange={(next) => setOn((state) => ({ ...state, [n.id]: next }))}
            />
          ))}
          <Switch className={own.row} label="Locked setting" checked={false} onChange={() => {}} aria-disabled="true" />
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Segmented</span>
        <SegmentedControl label="Period" options={PERIODS} value={period} onChange={setPeriod} />
        <SegmentedControl label="Period, small" size="sm" options={PERIODS} value={period} onChange={setPeriod} />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Slider</span>
        <div className={own.wide}>
          <Slider label="Daily limit" value={limit} onChange={setLimit} format={(v) => `${v}%`} />
        </div>
      </div>
    </KitSection>
  )
}
