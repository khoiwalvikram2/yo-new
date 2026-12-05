import { useState } from 'react'
import { IconArrowDownLeft, IconArrowUpRight, IconUsers } from '@tabler/icons-react'
import { Button } from '@/ui/components/Button'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { DateRangeField } from '@/ui/components/DateRangeField'
import { DescriptionList } from '@/ui/components/DescriptionList'
import { FilterBar } from '@/ui/components/FilterBar'
import { FilterChips } from '@/ui/components/FilterChips'
import { ListRow } from '@/ui/components/ListRow'
import { Meter } from '@/ui/components/Meter'
import { Pagination } from '@/ui/components/Pagination'
import { SearchField } from '@/ui/components/SearchField'
import { Select } from '@/ui/components/Select'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { StatusPill } from '@/ui/components/StatusPill'
import { Tabs } from '@/ui/components/Tabs'
import { KitSection, type KitSectionMeta } from '../KitSection'
import styles from '../KitPreviewPage.module.css'
import own from './DataSection.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'data', title: 'Tables and data', order: 70 }

interface Request {
  id: string
  who: string
  method: string
  amount: number
  status: 'pending' | 'done' | 'rejected'
  at: string
}

const REQUESTS: Request[] = [
  { id: 'D-1042', who: 'Aarav Mehta', method: 'UPI', amount: 25000, status: 'pending', at: '10:42' },
  { id: 'D-1041', who: 'Rohan Das', method: 'IMPS', amount: 1250.5, status: 'done', at: '10:31' },
  { id: 'D-1040', who: 'Sana Qureshi', method: 'UPI', amount: 480000, status: 'done', at: '10:12' },
  { id: 'D-1039', who: 'Vikram Rao', method: 'NEFT', amount: 9800, status: 'rejected', at: '09:58' },
  { id: 'D-1038', who: 'Meera Iyer', method: 'UPI', amount: 5000, status: 'pending', at: '09:40' },
]

const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`

const COLUMNS: DataTableColumn<Request>[] = [
  { key: 'who', header: 'Player', emphasis: 'key', sort: (a, b) => a.who.localeCompare(b.who), cell: (r) => r.who },
  { key: 'method', header: 'Method', emphasis: 'dim', cell: (r) => r.method },
  { key: 'amount', header: 'Amount', align: 'right', sort: (a, b) => a.amount - b.amount, cell: (r) => money(r.amount) },
  {
    key: 'status',
    header: 'Status',
    cell: (r) => (
      <StatusPill tone={r.status === 'done' ? 'ok' : r.status === 'rejected' ? 'neg' : 'warn'}>
        {r.status === 'done' ? 'Paid' : r.status === 'rejected' ? 'Rejected' : 'Waiting'}
      </StatusPill>
    ),
  },
  { key: 'at', header: 'Time', emphasis: 'dim', align: 'right', cell: (r) => r.at },
]

const rowActions = () => ({
  primary: <Button size="sm">Review</Button>,
  menu: [{ key: 'copy', label: 'Copy UTR', onSelect: () => {} }],
})

const card = (r: Request) => ({
  title: r.who,
  value: money(r.amount),
  meta: <><span>{r.id}</span><span>{r.method}</span><span>{r.at}</span></>,
})

// The head of a page's table card: the status tabs (segmented, with counts) and one search field.
const QUEUE_TABS = [
  { value: 'pending', label: 'Pending', count: 12 },
  { value: 'hold', label: 'On hold', count: 0 },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
]

const STATUS = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Waiting' },
  { value: 'done', label: 'Paid' },
]

export default function DataSection() {
  const [selected, setSelected] = useState<Set<string>>(new Set(['D-1041']))
  const [page, setPage] = useState(2)
  const [size, setSize] = useState(10)
  const [status, setStatus] = useState('pending')
  const [period, setPeriod] = useState<{ preset: string; from?: string; to?: string }>({ preset: 'today' })
  const [chips, setChips] = useState(['Status', 'Method'])
  const [queue, setQueue] = useState('pending')
  const [query, setQuery] = useState('')
  const sel = { selected, onChange: setSelected, label: (r: Request) => r.who }

  return (
    <KitSection id={meta.id} title={meta.title} note="Tables read left to right with hairlines, a tint for the row you point at, the one open, and the ones you chose. On a phone the rows become cards.">
      <div className={own.bleed}>
        <DataTable
          columns={COLUMNS}
          rows={REQUESTS}
          rowKey={(r) => r.id}
          label="Deposit requests, default density"
          toolbar={
            <div className={own.head}>
              <Tabs variant="segmented" label="Status" idPrefix="kit-queue" items={QUEUE_TABS} value={queue} onChange={setQueue} />
              <SearchField label="Search requests" hideLabel placeholder="Search a player" value={query} onChange={setQuery} className={own.search} />
            </div>
          }
          selection={sel}
          rowActions={rowActions}
          openRowKey="D-1042"
          onRowActivate={() => {}}
          card={card}
          pagination={{ current: page, pageSize: size, total: 86, onChange: setPage, onPageSizeChange: setSize, itemName: 'requests' }}
        />
      </div>
      <div className={own.bleed}>
        <DataTable
          columns={COLUMNS}
          rows={REQUESTS.slice(0, 3)}
          rowKey={(r) => r.id}
          label="Deposit requests, compact density"
          density="compact"
          onRowActivate={() => {}}
        />
      </div>
      <FilterBar
        activeCount={chips.length}
        onClearAll={() => setChips([])}
        summary={<><b>5</b> of <b>86</b> requests</>}
      >
        <Select label="Status" layout="inline" size="sm" options={STATUS} value={status} onChange={setStatus} />
        <DateRangeField
          presets={[{ value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }, { value: 'custom', label: 'Custom' }]}
          appliedPreset={period.preset}
          appliedFrom={period.from}
          appliedTo={period.to}
          onApply={(applied) => setPeriod(applied.kind === 'preset' ? { preset: applied.preset } : { preset: 'custom', from: applied.from, to: applied.to })}
          onReset={() => setPeriod({ preset: 'today' })}
        />
      </FilterBar>
      <FilterChips
        chips={chips.map((key) => ({ key, label: key, value: key === 'Status' ? 'Waiting' : 'UPI', onRemove: () => setChips((c) => c.filter((k) => k !== key)) }))}
        onClearAll={() => setChips([])}
      />
      <Pagination current={3} pageSize={10} total={86} onChange={() => {}} onPageSizeChange={() => {}} itemName="players" />
      <StatStrip label="Today">
        <Stat variant="bare" label="Deposits" value="₹4.2L" delta={{ value: '12%', dir: 'up' }} />
        <Stat variant="bare" label="Withdrawals" value="₹3.1L" delta={{ value: '4%', dir: 'down' }} />
        <Stat variant="bare" label="New players" value="148" note="Since midnight" />
        <Stat variant="bare" label="On hold" value="7" />
      </StatStrip>
      <div className={styles.row}>
        <div className={own.col}>
          <DescriptionList
            items={[
              { term: 'Player', value: 'Aarav Mehta' },
              { term: 'UTR', value: '4021 8830 1177' },
              { term: 'Method', value: 'UPI' },
              { term: 'Note', value: 'Account name differs from KYC.', note: true },
            ]}
          />
        </div>
        <ul className={own.list}>
          <ListRow variant="feed" icon={<IconArrowDownLeft size={16} stroke={1.75} />} title="Deposit of ₹25,000 waiting" sub="Aarav Mehta" age="2m" />
          <ListRow variant="feed" icon={<IconArrowUpRight size={16} stroke={1.75} />} title="Withdrawal paid" sub="Sana Qureshi" age="14m" hue={3} />
          <ListRow variant="stat" icon={<IconUsers size={16} stroke={1.75} />} label="Active players" value="1,284" />
        </ul>
        <div className={own.colNarrow}>
          <Meter value={62} label="Daily limit used" />
          <Meter value={86} tone="warn" label="Nearly at the limit" />
          <Meter value={104} tone="neg" label="Over the limit" />
        </div>
      </div>
    </KitSection>
  )
}
