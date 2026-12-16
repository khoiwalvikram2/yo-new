import { useEffect, useId, useMemo, useState } from 'react'
import { AlertCircle, Building, Coins, CreditCard, QrCode } from 'lucide-react'
import { PaymentMethodCard, type PaymentMethod } from './PaymentMethodCard'

interface PaymentMethodSelectorProps {
  methods: PaymentMethod[]
  loading?: boolean
  error?: string | null
  selectedMethodId?: string
  onSelect: (method: PaymentMethod) => void
  amount: number
  disabled?: boolean
  prominentAccountLimits?: boolean
}

/** The method types, in the owner's order (2026-12-16): UPI, Bank Account, Crypto, Payment Gateway. */
const METHOD_TYPES = [
  { type: 'upi', label: 'UPI', icon: QrCode },
  { type: 'bank', label: 'Bank Account', icon: Building },
  { type: 'crypto', label: 'Crypto', icon: Coins },
  { type: 'gateway', label: 'Payment Gateway', icon: CreditCard },
] as const

type MethodType = PaymentMethod['type']

const fits = (method: PaymentMethod, amount: number) =>
  (method.minAmount == null || amount >= method.minAmount) && (method.maxAmount == null || amount <= method.maxAmount)

/** The accounts that take `amount`, type by type in the order the types show. */
export function methodsForAmount(methods: PaymentMethod[], amount: number): PaymentMethod[] {
  return METHOD_TYPES.flatMap(({ type }) => methods.filter((method) => method.type === type && fits(method, amount)))
}

/**
 * "Choose a payment method" (owner 2026-12-16): the types that have an account for the amount (UPI, Bank Account,
 * Crypto, Payment Gateway). A type opens on the account last picked in it, else its first. No account cards for UPI,
 * Bank Account or Crypto (owner 2026-12-16): the Deposit page shows every account of the open type one below the other,
 * and the player marks the one they paid to. Gateways have no details to show, so two or more stay cards to choose from.
 */
export function PaymentMethodSelector({
  methods,
  loading,
  error,
  selectedMethodId,
  onSelect,
  amount,
  disabled = false,
  prominentAccountLimits = false,
}: PaymentMethodSelectorProps) {
  const titleId = useId()
  const offered = useMemo(() => methodsForAmount(methods, amount), [methods, amount])
  const selected = offered.find((method) => method.id === selectedMethodId) ?? null
  const [picked, setPicked] = useState<Partial<Record<MethodType, string>>>({})
  useEffect(() => {
    if (!selected) return
    setPicked((current) => (current[selected.type] === selected.id ? current : { ...current, [selected.type]: selected.id }))
  }, [selected?.id, selected?.type])

  const types = METHOD_TYPES.filter(({ type }) => offered.some((method) => method.type === type))
  const openType = selected?.type ?? null
  const gateways = openType === 'gateway' ? offered.filter((method) => method.type === 'gateway') : []
  const open = (type: MethodType) => {
    const ofType = offered.filter((method) => method.type === type)
    const next = ofType.find((method) => method.id === picked[type]) ?? ofType[0]
    if (next && next.id !== selectedMethodId) onSelect(next)
  }

  return (
    <section className="dep-method-step" aria-labelledby={titleId}>
      <h3 id={titleId} className="dep-section-title">Choose a payment method</h3>
      {loading ? (
        <div className="dep-types" aria-busy="true">
          {[1, 2, 3].map((i) => <div key={i} className="dep-type is-skeleton animate-pulse" />)}
        </div>
      ) : error ? (
        <div className="dep-alert">
          <AlertCircle />
          <p>{error}</p>
        </div>
      ) : offered.length === 0 ? (
        <div className="dep-method-empty">
          <AlertCircle />
          <p>No methods for this amount</p>
        </div>
      ) : (
        <>
          <div className="dep-types" role="group" aria-label="Payment method">
            {types.map(({ type, label, icon: Icon }) => (
              <button
                key={type}
                type="button"
                aria-pressed={openType === type}
                onClick={() => open(type)}
                disabled={disabled}
                className={`dep-type is-${type}${openType === type ? ' is-selected' : ''}`}
              >
                <span className="dep-type-icon" aria-hidden="true"><Icon /></span>
                <span className="dep-type-name">{label}</span>
              </button>
            ))}
          </div>
          {gateways.length > 1 && (
            <div className="dep-accounts" role="group" aria-label="Gateways">
              <p className="dep-accounts-title">Choose a gateway</p>
              <div className="dep-methods is-cards">
                {gateways.map((method) => (
                  <PaymentMethodCard
                    key={method.id}
                    method={method}
                    isSelected={selectedMethodId === method.id}
                    onClick={() => onSelect(method)}
                    disabled={disabled}
                    prominentAccountLimits={prominentAccountLimits}
                    compact
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
