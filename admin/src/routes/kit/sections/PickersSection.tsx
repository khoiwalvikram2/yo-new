import { useState, type ReactNode } from 'react'
import { IconClock, IconCopy, IconDots, IconUser, IconX } from '@tabler/icons-react'
import { Button } from '@/ui/components/Button'
import { Combobox } from '@/ui/components/Combobox'
import { DateField } from '@/ui/components/DateField'
import { DateRangeField } from '@/ui/components/DateRangeField'
import { DateTimeField } from '@/ui/components/DateTimeField'
import { IconButton } from '@/ui/components/IconButton'
import { Menu, MenuItem, MenuSeparator } from '@/ui/components/Menu'
import { MultiSelect } from '@/ui/components/MultiSelect'
import { Popover } from '@/ui/components/Popover'
import { Select } from '@/ui/components/Select'
import { Sheet } from '@/ui/components/Sheet'
import { TimeField } from '@/ui/components/TimeField'
import { Tooltip } from '@/ui/components/Tooltip'
import { KitSection, type KitSectionMeta } from '../KitSection'
import styles from '../KitPreviewPage.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'pickers', title: 'Pickers', order: 50 }

const PROCESSING = [
  { value: 'instant', label: 'Instant' },
  { value: '30m', label: 'Within 30 minutes' },
  { value: '2h', label: 'Within 2 hours' },
  { value: 'day', label: 'Same day' },
]
// Grouped, with secondary text and a row that cannot be chosen: the rows the themed list and its sheet draw.
const SPEEDS = [
  { value: 'instant', label: 'Instant', group: 'Automatic', description: 'UPI' },
  { value: '30m', label: 'Within 30 minutes', group: 'Automatic', description: 'IMPS' },
  { value: '2h', label: 'Within 2 hours', group: 'Reviewed' },
  { value: 'day', label: 'Same day', group: 'Reviewed' },
  { value: 'next', label: 'Next working day', group: 'Reviewed', disabled: true },
]
const BANKS = ['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank', 'Kotak Mahindra Bank', 'Yes Bank', 'Bank of Baroda']
  .map((label) => ({ value: label, label }))
const WHITELABELS = ['rosebet.club', 'RoyalBet', 'Lotus247', 'TigerExch', 'SkyExchange', 'Rosebet Club Premium Gold Tier']
  .map((label) => ({ value: label, label }))
// The ranges every date filter in the admin offers (rangePresets.ts): the panel stages them as its chips.
const PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'lastWeek', label: 'Last week' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'custom', label: 'Custom' },
]

function Cell({ children, width = 280, max = 360 }: { children: ReactNode; width?: number; max?: number }) {
  return <div style={{ flex: `1 1 ${width}px`, minWidth: 0, maxWidth: max }}>{children}</div>
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      {children}
    </div>
  )
}

export default function PickersSection() {
  const [processing, setProcessing] = useState('30m')
  const [bank, setBank] = useState<string | null>('HDFC Bank')
  const [labels, setLabels] = useState<string[]>(WHITELABELS.slice(0, 5).map((o) => o.value))
  const [tier, setTier] = useState<string[]>(['Rosebet Club Premium Gold Tier'])
  const [day, setDay] = useState('2026-12-03')
  const [period, setPeriod] = useState<{ preset: string; from?: string; to?: string }>({ preset: 'lastWeek' })
  const [starts, setStarts] = useState('2026-12-03T09:00')
  const [sheetOpen, setSheetOpen] = useState(false)

  return (
    <KitSection id={meta.id} title={meta.title} note="They open next to the field. On a phone, and when a select is tapped with a finger, they open as a sheet from the bottom, with a title and Done.">
      <Row label="Select">
        <Cell><Select label="Processing time" layout="stacked" options={SPEEDS} value={processing} onChange={setProcessing} /></Cell>
        <Cell><Combobox label="Bank (searchable)" options={BANKS} value={bank} onChange={setBank} clearable /></Cell>
      </Row>
      <Row label="Multi-select">
        <Cell width={360}><MultiSelect label="Whitelabels" options={WHITELABELS} value={labels} onChange={setLabels} help="Click a name to remove it." /></Cell>
        <Cell width={200} max={220}><MultiSelect label="A long name" options={WHITELABELS} value={tier} onChange={setTier} /></Cell>
      </Row>
      <Row label="Date">
        <Cell><DateField label="Goes live on" value={day} onChange={setDay} help="Earliest is today." /></Cell>
        <Cell>
          <DateRangeField
            label="Active dates"
            size="md"
            presets={PRESETS}
            appliedPreset={period.preset}
            appliedFrom={period.from}
            appliedTo={period.to}
            onApply={(applied) => setPeriod(applied.kind === 'preset' ? { preset: applied.preset } : { preset: 'custom', from: applied.from, to: applied.to })}
            onReset={() => setPeriod({ preset: 'lastWeek' })}
          />
        </Cell>
      </Row>
      <Row label="Date and time">
        <Cell><DateTimeField label="Starts" value={starts} onChange={setStarts} /></Cell>
        <Cell width={200}><TimeField label="Opens" defaultValue="09:00" /></Cell>
      </Row>
      <Row label="States">
        <Cell><Select label="Payout bank" layout="stacked" options={PROCESSING} value="" placeholder="Choose one" onChange={() => {}} error="Choose how fast players are paid." /></Cell>
        <Cell><DateField label="Ends on" value="" onChange={() => {}} disabled /></Cell>
      </Row>
      <Row label="Small (filter bars)">
        <Cell width={200}><Select label="Speed" layout="stacked" size="sm" options={PROCESSING} value={processing} onChange={setProcessing} /></Cell>
        <Cell><DateTimeField label="Until" size="sm" value={starts} onChange={setStarts} /></Cell>
        <Cell width={200}><TimeField label="Closes" size="sm" defaultValue="21:00" /></Cell>
      </Row>
      <Row label="Menu and popover">
        <Menu trigger={<IconButton label="More actions" icon={<IconDots size={18} stroke={1.75} />} />}>
          <MenuItem icon={<IconUser size={16} stroke={1.75} />}>View player</MenuItem>
          <MenuItem icon={<IconCopy size={16} stroke={1.75} />}>Copy UTR</MenuItem>
          <MenuItem icon={<IconClock size={16} stroke={1.75} />}>Hold for review</MenuItem>
          <MenuSeparator />
          <MenuItem icon={<IconX size={16} stroke={1.75} />} tone="danger">Reject…</MenuItem>
        </Menu>
        <Popover label="On hold" arrow placement="bottom-start" trigger={<Button>Why on hold?</Button>}>
          {({ close }) => (
            <div style={{ display: 'grid', gap: 10, width: 260, padding: '12px 14px' }}>
              <strong>Why is this on hold?</strong>
              <span style={{ color: 'var(--ink-3)', fontSize: 'var(--t-sec)', lineHeight: 'var(--l-sec)' }}>
                The account name differs from KYC. Someone needs to look before money moves.
              </span>
              <Button onClick={close}>Got it</Button>
            </div>
          )}
        </Popover>
        <Tooltip content="Copy UTR">
          <IconButton label="Copy the UTR" icon={<IconCopy size={18} stroke={1.75} />} />
        </Tooltip>
      </Row>
      <Row label="Sheet">
        <Button onClick={() => setSheetOpen(true)}>Open a sheet</Button>
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen} title="Rows per page">
          <p style={{ margin: '4px 10px 8px', color: 'var(--ink-3)' }}>Every picker uses this on a phone: grabber, title and Done.</p>
        </Sheet>
      </Row>
    </KitSection>
  )
}
