import { useState, type ReactNode } from 'react'
import { IconBell, IconInbox, IconSettings } from '@tabler/icons-react'
import { Avatar } from '@/ui/components/Avatar'
import { Badge } from '@/ui/components/Badge'
import { Breadcrumb } from '@/ui/components/Breadcrumb'
import { Card } from '@/ui/components/Card'
import { CodeBlock } from '@/ui/components/CodeBlock'
import { Divider } from '@/ui/components/Divider'
import { EmptyState } from '@/ui/components/EmptyState'
import { FileField } from '@/ui/components/FileField'
import { ImagePreview } from '@/ui/components/ImagePreview'
import { Kbd } from '@/ui/components/Kbd'
import { LoadingState } from '@/ui/components/LoadingState'
import { Notice } from '@/ui/components/Notice'
import { PageHeader } from '@/ui/components/PageHeader'
import { Skeleton } from '@/ui/components/Skeleton'
import { Spinner } from '@/ui/components/Spinner'
import { StatusPill, type StatusPillTone } from '@/ui/components/StatusPill'
import { Steps } from '@/ui/components/Steps'
import { Tabs } from '@/ui/components/Tabs'
import { KitSection, type KitSectionMeta } from '../KitSection'
import styles from '../KitPreviewPage.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'feedback', title: 'Status and display', order: 80 }

// A status word gives the pill its tone and icon; a caution with no status word names its tone.
const PILLS: readonly { label: string; status?: string; tone?: StatusPillTone }[] = [
  { label: 'Pending', status: 'pending' },
  { label: 'Approved', status: 'approved' },
  { label: 'Needs review', tone: 'warn' },
  { label: 'Failed', status: 'failed' },
  { label: 'Live', status: 'live' },
  { label: 'Paused', status: 'paused' },
]
const FEW_TABS = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open', count: 12 },
  { value: 'done', label: 'Done' },
]
const MANY_TABS = ['Overview', 'Players', 'Bets', 'Deposits', 'Withdrawals', 'Commission', 'Settlement', 'Security'].map((label) => ({
  value: label.toLowerCase(),
  label,
}))
const STEPS = [
  { title: 'Details', description: 'Name and schedule' },
  { title: 'Limits', description: 'Stakes and rates' },
  { title: 'Review' },
  { title: 'Publish' },
]
const LONG_STEPS = [{ title: 'Account' }, { title: 'Bank details and verification' }, { title: 'Review' }, { title: 'Publish' }]
const PICTURE = `data:image/svg+xml;base64,${btoa(
  "<svg xmlns='http://www.w3.org/2000/svg' width='336' height='208'><rect width='336' height='208' fill='#c7c7d1'/><circle cx='110' cy='80' r='28' fill='#ececf1'/><path d='M0 208l120-80 80 50 60-40 76 70z' fill='#9a9aa8'/></svg>",
)}`

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      {children}
    </div>
  )
}

export default function FeedbackSection() {
  const [line, setLine] = useState('all')
  const [wide, setWide] = useState('overview')
  const [seg, setSeg] = useState('all')
  const [segWide, setSegWide] = useState('overview')
  const [step, setStep] = useState(1)

  return (
    <KitSection id={meta.id} title={meta.title} note="Every status has an icon and a word. Grey waits, green is done, yellow is caution, red is danger, sky blue is in progress. A label that names a kind or a tag is a grey badge with no icon.">
      <Row label="Status pills">
        {PILLS.map(({ label, status, tone }) => <StatusPill key={label} status={status} tone={tone}>{label}</StatusPill>)}
        <StatusPill tone="ok" icon={false}>No icon</StatusPill>
        <StatusPill>UPI</StatusPill>
      </Row>
      <Row label="Badges">
        <Badge count={7} />
        <Badge count={120} max={99} tone="solid" />
        <Badge label="UPI" />
        <Badge label="VIP Gold" />
        <Badge label="Sports" />
      </Row>
      <Row label="Notices">
        <div style={{ display: 'grid', gap: 8, flex: '1 1 320px', minWidth: 0 }}>
          <Notice tone="neutral" title="Waiting">Nothing needs you yet.</Notice>
          <Notice tone="info" title="In progress">Your export is being prepared.</Notice>
          <Notice tone="warn" title="Check this">Two payouts are over the daily limit.</Notice>
          <Notice tone="error" title="Could not save">Try again in a moment.</Notice>
          <Notice tone="ok" title="Done">All 14 payouts were settled.</Notice>
        </div>
      </Row>
      <Row label="Empty state">
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <EmptyState icon={<IconInbox size={20} />} title="Nothing waiting" description="New requests show up here as they arrive." />
        </div>
      </Row>
      <Row label="Loading">
        <div style={{ flex: '1 1 240px', minWidth: 0 }}><Skeleton lines={3} /></div>
        <Spinner size="sm" />
        <Spinner size="md" />
        <Spinner size="lg" />
        <div style={{ flex: '1 1 240px', minWidth: 0 }}><LoadingState minHeight={192} /></div>
      </Row>
      <Row label="Avatars, keys">
        <Avatar name="Asha Rao" />
        <Avatar name="Dev Patel" size={22} />
        <Avatar />
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
        <Kbd>Esc</Kbd>
      </Row>
      <Row label="Code, divider">
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <CodeBlock label="Request" code={'GET /api/payouts?status=pending\nAuthorization: Bearer ****'} />
          <div style={{ height: 12 }} />
          <Divider />
        </div>
      </Row>
      <Row label="Card">
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <Card title="Today" sub="Updated a minute ago" tools={<IconBell size={16} aria-hidden="true" />} live>
            A card has a 26px radius, a soft shadow and no edge.
          </Card>
        </div>
      </Row>
      <Row label="Page header">
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <PageHeader title="Payouts" meta={<StatusPill status="live">Live</StatusPill>} actions={<IconSettings size={18} aria-hidden="true" />} />
          <Breadcrumb />
        </div>
      </Row>
      <Row label="Line tabs">
        <Tabs label="Status" idPrefix="fb-line" items={FEW_TABS} value={line} onChange={setLine} />
      </Row>
      <Row label="Line tabs, many">
        <div style={{ flex: '1 1 0', minWidth: 0 }}>
          <Tabs label="Sections" idPrefix="fb-wide" items={MANY_TABS} value={wide} onChange={setWide} />
        </div>
      </Row>
      <Row label="Segmented tabs">
        <Tabs variant="segmented" label="Range" idPrefix="fb-seg" items={FEW_TABS} value={seg} onChange={setSeg} />
      </Row>
      <Row label="Segmented, many">
        <div style={{ flex: '1 1 0', minWidth: 0, maxWidth: 390 }}>
          <Tabs variant="segmented" label="Sections" idPrefix="fb-segw" items={MANY_TABS} value={segWide} onChange={setSegWide} />
        </div>
      </Row>
      <Row label="Steps">
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <Steps label="Setup" steps={STEPS} current={step} onSelect={setStep} />
        </div>
      </Row>
      <Row label="Steps, long title">
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <Steps label="Payout setup" steps={LONG_STEPS} current={1} />
        </div>
      </Row>
      <Row label="Image preview">
        <ImagePreview src={PICTURE} alt="Sample picture" />
      </Row>
      <Row label="File field">
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <FileField label="Documents" accept="image/*" help="PNG or JPG, up to 2 MB" onFiles={() => {}} />
        </div>
      </Row>
    </KitSection>
  )
}
