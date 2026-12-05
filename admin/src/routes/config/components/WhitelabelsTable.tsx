import { useState, type MouseEvent } from 'react'
import {
  IconBolt,
  IconCash,
  IconDots,
  IconEye,
  IconKey,
  IconLoader2,
  IconSettings,
  IconWorld,
} from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { Avatar } from '@/ui/components/Avatar'
import { Card } from '@/ui/components/Card'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import { Menu, MenuItem, MenuSeparator } from '@/ui/components/Menu'
import { SearchField } from '@/ui/components/SearchField'
import { Badge } from '@/ui/components/Badge'
import { StatusPill } from '@/ui/components/StatusPill'
import { strokeFor } from '@/ui/components/icons'
import {
  PAGE_SIZE_OPTIONS,
  appConfigurationPath,
  creditStanding,
  shareChipText,
  shareRatesFor,
  whitelabelStatusLabel,
  whitelabelStatusTone,
  type Whitelabel,
  type WhitelabelStatusTone,
} from '../whitelabelsListModel'
import styles from '../WhitelabelsListPage.module.css'

const ROW_ICON = 15
const MENU_ICON = 16

export interface WhitelabelsTableProps {
  /** The rows on the current page. */
  rows: readonly Whitelabel[]
  total: number
  fetching: boolean
  search: string
  onSearchChange: (value: string) => void
  /** From the row's menu there is no event: the menu's trigger was remembered when it opened. */
  onViewDetails: (whitelabel: Whitelabel, event?: MouseEvent<HTMLElement>) => void
  onTrigger: (event: MouseEvent<HTMLElement>) => void
  onAdjustCredit: (whitelabel: Whitelabel) => void
  onGenerateCategories: (whitelabel: Whitelabel) => void
  onResetAdminPassword?: (whitelabel: Whitelabel) => void
  generatingTenantId?: string | null
  page: number
  pageSize: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
}

function Favicon({ whitelabel }: { whitelabel: Whitelabel }) {
  const [failed, setFailed] = useState(false)
  if (!whitelabel.faviconUrl || failed) return <Avatar name={whitelabel.name} size={34} hue="auto" />
  return (
    <span className={styles.favicon}>
      <img
        src={whitelabel.faviconUrl}
        alt={`${whitelabel.name} favicon`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
    </span>
  )
}

function amountToneClass(tone: WhitelabelStatusTone): string {
  if (tone === 'neg') return styles.amountNeg
  if (tone === 'warn') return styles.amountWarn
  return styles.amountOk
}

export function WhitelabelsTable({
  rows,
  total,
  fetching,
  search,
  onSearchChange,
  onViewDetails,
  onTrigger,
  onAdjustCredit,
  onGenerateCategories,
  onResetAdminPassword,
  generatingTenantId,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: WhitelabelsTableProps) {
  const navigate = useNavigate()
  const { formatAmount } = useCurrency()

  const columns: DataTableColumn<Whitelabel>[] = [
    {
      key: 'whitelabel',
      header: 'Whitelabel',
      minWidth: 224,
      cell: (whitelabel) => (
        <span className={styles.identity}>
          <Favicon key={whitelabel.faviconUrl || whitelabel.id} whitelabel={whitelabel} />
          <span className={styles.identityCopy}>
            {/* The name opens the details drawer (it was the row's eye button). */}
            <button type="button" className={styles.identityName} onClick={(event) => onViewDetails(whitelabel, event)}>
              {whitelabel.name}
            </button>
            {/* The primary domain shares the name's quiet line (it was its own column), so the table fits 1280px. */}
            <span className={styles.identityId}>{whitelabel.domain ? `${whitelabel.domain} · ` : ''}ID: {whitelabel.id}</span>
          </span>
        </span>
      ),
    },
    {
      key: 'share',
      header: 'Share %',
      minWidth: 224,
      cell: (whitelabel) => (
        <span className={styles.shareRates}>
          {shareRatesFor(whitelabel).map((rate) => (
            <Badge key={rate.domain} label={shareChipText(rate)} />
          ))}
        </span>
      ),
    },
    {
      key: 'creditLimit',
      header: 'Credit Limit',
      align: 'right',
      minWidth: 132,
      // Credit Used is the limit's quiet line (it was its own column).
      cell: (whitelabel) => (
        <span className={styles.amountStack}>
          <span className={styles.amount}>{formatAmount(Number(whitelabel.creditLimit || 0))}</span>
          <span className={styles.secondary}>Used {formatAmount(Number(whitelabel.creditUsed || 0))}</span>
        </span>
      ),
    },
    {
      key: 'creditAvailable',
      header: 'Credit Available',
      align: 'right',
      minWidth: 148,
      cell: (whitelabel) => {
        const standing = creditStanding(whitelabel)
        return (
          <span className={styles.amountStack}>
            <span className={amountToneClass(standing.tone)}>{formatAmount(standing.available)}</span>
            <span className={styles.secondary}>{standing.usageText}</span>
          </span>
        )
      },
    },
    {
      key: 'status',
      header: 'Status',
      minWidth: 104,
      cell: (whitelabel) => (
        <StatusPill tone={whitelabelStatusTone(whitelabel.status)}>
          {whitelabelStatusLabel(whitelabel.status)}
        </StatusPill>
      ),
    },
  ]

  const menuIcon = (Glyph: typeof IconCash, spinning = false) => (
    <Glyph
      size={MENU_ICON}
      stroke={strokeFor(MENU_ICON)}
      className={spinning ? styles.spin : undefined}
    />
  )

  return (
    <Card body="table" aria-label="Whitelabels">
      <div className={styles.cardHead}>
        <SearchField
          className={styles.search}
          size="sm"
          label="Search whitelabels"
          hideLabel
          placeholder="Name, domain or ID"
          value={search}
          onChange={onSearchChange}
        />
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(whitelabel) => whitelabel.id}
        label="Whitelabels"
        state={fetching ? 'loading' : 'ready'}
        width="wide"
        empty={(
          <EmptyState
            title="No whitelabels found"
            icon={<IconWorld size={20} stroke={strokeFor(20)} />}
          />
        )}
        pagination={
          total > 0
            ? {
                current: page,
                pageSize,
                total,
                onChange: onPageChange,
                onPageSizeChange,
                itemName: 'whitelabels',
                pageSizeOptions: PAGE_SIZE_OPTIONS,
              }
            : false
        }
        rowActions={(whitelabel) => ({
          primary: (
            <span className={styles.rowActions}>
              <Menu
                trigger={(
                  <IconButton
                    size="sm"
                    label={`More actions for ${whitelabel.name}`}
                    icon={<IconDots size={ROW_ICON} stroke={strokeFor(ROW_ICON)} />}
                    onClick={onTrigger}
                  />
                )}
              >
                <MenuItem icon={menuIcon(IconEye)} onSelect={() => onViewDetails(whitelabel)}>
                  View Details
                </MenuItem>
                <MenuItem icon={menuIcon(IconCash)} onSelect={() => onAdjustCredit(whitelabel)}>
                  Adjust Credit
                </MenuItem>
                <MenuItem icon={menuIcon(IconSettings)} onSelect={() => navigate(appConfigurationPath(whitelabel.id))}>
                  App Configuration
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  icon={menuIcon(generatingTenantId === whitelabel.id ? IconLoader2 : IconBolt, generatingTenantId === whitelabel.id)}
                  disabled={generatingTenantId === whitelabel.id}
                  onSelect={() => onGenerateCategories(whitelabel)}
                >
                  {generatingTenantId === whitelabel.id ? 'Generating casino categories…' : 'Generate casino categories'}
                </MenuItem>
                {onResetAdminPassword ? (
                  <>
                    <MenuSeparator />
                    <MenuItem
                      icon={menuIcon(IconKey)}
                      tone="danger"
                      onSelect={() => onResetAdminPassword(whitelabel)}
                    >
                      Reset Admin Password
                    </MenuItem>
                  </>
                ) : null}
              </Menu>
            </span>
          ),
        })}
      />
    </Card>
  )
}
