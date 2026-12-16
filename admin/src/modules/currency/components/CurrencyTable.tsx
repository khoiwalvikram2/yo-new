import type { ReactNode } from 'react'
import {
  IconBan,
  IconCircleCheck,
  IconInbox,
  IconPencil,
  IconTrash,
} from '@tabler/icons-react'
import type { Currency } from '@/shared/types/currency'
import { useCurrencyActions } from '@/shared/core/useCurrency'
import { formatExchangeRate } from '@/routes/currency/currencyManagementModel'
import { Card } from '@/ui/components/Card'
import { confirm } from '@/ui/components/confirm'
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { IconButton } from '@/ui/components/IconButton'
import type { MenuItemSpec } from '@/ui/components/Menu'
import { strokeFor } from '@/ui/components/icons'
import { StatusPill } from '@/ui/components/StatusPill'
import { Tooltip } from '@/ui/components/Tooltip'
import styles from './CurrencyTable.module.css'

interface CurrencyTableProps {
  currencies: Currency[]
  loading?: boolean
  /** currency.list update: Edit, Activate and Deactivate. Without it they are not offered (the server refuses them). */
  canUpdate: boolean
  /** currency.list delete. */
  canDelete: boolean
  onEdit: (currency: Currency) => void
  footer?: ReactNode
}

interface ActionBusy {
  activate: boolean
  deactivate: boolean
  delete: boolean
}

const ACTION_ICON_SIZE = 15

/** The row's one visible icon: Edit, or its spinner while it runs. */
function EditAction({ currency, onEdit }: { currency: Currency; onEdit: () => void }) {
  return (
    <Tooltip content="Edit currency">
      <IconButton
        size="sm"
        label={`Edit ${currency.code}`}
        icon={<IconPencil size={ACTION_ICON_SIZE} stroke={strokeFor(ACTION_ICON_SIZE)} />}
        onClick={onEdit}
      />
    </Tooltip>
  )
}

/**
 * The currencies card: the rows of the current page and their actions. It has no head: the toolbar carries
 * the title and the count, and Export Excel is in the toolbar menu. The table's own mutations, confirmations
 * and copy are the legacy ones; the Apollo notification link still reports each action's server message.
 */
export function CurrencyTable({
  currencies,
  loading = false,
  canUpdate,
  canDelete,
  onEdit,
  footer,
}: CurrencyTableProps) {
  const { deleteCurrency, activateCurrency, deactivateCurrency, loading: actionLoading } = useCurrencyActions()

  const handleDelete = async (code: string) => {
    await deleteCurrency(code)
  }

  const handleActivate = async (code: string) => {
    await activateCurrency(code)
  }

  const handleDeactivate = async (code: string) => {
    await deactivateCurrency(code)
  }

  // The legacy Popconfirm copy, now the modal confirmation (D5). A rejected mutation keeps it open with its
  // error for a retry.
  const requestDeactivate = (code: string) => {
    void confirm({
      title: 'Deactivate currency?',
      confirmLabel: 'Deactivate',
      cancelLabel: 'Cancel',
      onConfirm: () => handleDeactivate(code),
    })
  }

  const requestDelete = (currency: Currency) => {
    if (currency.isActive || actionLoading.delete) return
    void confirm({
      title: 'Delete currency?',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      tone: 'danger',
      onConfirm: () => handleDelete(currency.code),
    })
  }

  // No confirmation, as before. A failure is reported by the Apollo error link; the rejection is not
  // rethrown from the click.
  const activate = (code: string) => {
    handleActivate(code).catch(() => undefined)
  }

  const busy: ActionBusy = {
    activate: actionLoading.activate,
    deactivate: actionLoading.deactivate,
    delete: actionLoading.delete,
  }

  // An active currency cannot be deleted (legacy: a disabled button), nor anything while that kind of action runs.
  const rowMenu = (currency: Currency): MenuItemSpec[] => [
    ...(canUpdate
      ? [currency.isActive
        ? { key: 'deactivate', label: 'Deactivate', icon: <IconBan size={ACTION_ICON_SIZE} stroke={strokeFor(ACTION_ICON_SIZE)} />, disabled: busy.deactivate, onSelect: () => requestDeactivate(currency.code) }
        : { key: 'activate', label: 'Activate', icon: <IconCircleCheck size={ACTION_ICON_SIZE} stroke={strokeFor(ACTION_ICON_SIZE)} />, disabled: busy.activate, onSelect: () => activate(currency.code) }]
      : []),
    ...(canDelete
      ? [{ key: 'delete', label: 'Delete', tone: 'danger' as const, icon: <IconTrash size={ACTION_ICON_SIZE} stroke={strokeFor(ACTION_ICON_SIZE)} />, disabled: currency.isActive || busy.delete, onSelect: () => requestDelete(currency) }]
      : []),
  ]

  const columns: DataTableColumn<Currency>[] = [
    {
      key: 'currency',
      header: 'Currency',
      cell: (currency) => (
        <div className={styles.currencyCell}>
          <span className={styles.symbolTile} aria-hidden="true">{currency.symbol}</span>
          <span className={styles.currencyText}>
            <span className={styles.currencyName} title={currency.name}>{currency.name}</span>
            <span className={styles.currencyCode}>{currency.code}</span>
          </span>
        </div>
      ),
    },
    {
      key: 'code',
      header: 'Code',
      cell: (currency) => <span className={styles.codePill}>{currency.code}</span>,
    },
    {
      key: 'symbol',
      header: 'Symbol',
      cell: (currency) => <span className={styles.figure}>{currency.symbol}</span>,
    },
    {
      key: 'decimals',
      header: 'Decimals',
      align: 'center',
      cell: (currency) => <span className={styles.figure}>{currency.decimals}</span>,
    },
    {
      key: 'exchangeRate',
      header: 'Exchange rate',
      align: 'right',
      cell: (currency) => <span className={styles.rate}>{formatExchangeRate(currency.exchangeRate)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (currency) => (
        currency.isActive
          ? <StatusPill tone="ok">Active</StatusPill>
          : <StatusPill tone="neg">Inactive</StatusPill>
      ),
    },
  ]

  return (
    <Card body="table">
      <DataTable
        columns={columns}
        rows={currencies}
        rowKey={(currency) => currency.code}
        label="Currencies"
        state={loading ? 'loading' : 'ready'}
        empty={(
          <EmptyState
            title="No currencies found"
            icon={<IconInbox size={20} stroke={strokeFor(20)} />}
          />
        )}
        // One visible icon (Edit); Activate or Deactivate and Delete in the row's "…" menu (the page grammar).
        rowActions={canUpdate || canDelete ? (currency) => ({
          primary: canUpdate ? <EditAction currency={currency} onEdit={() => onEdit(currency)} /> : undefined,
          menu: rowMenu(currency),
        }) : undefined}
      />
      {footer}
    </Card>
  )
}
