/** Abbreviations that keep their capitals when a status word is put in sentence case. */
const KEEP = new Set(['OTP', 'SMS', 'CRM', 'API', 'IP', 'ID', 'KYC', 'UPI', 'PG', 'AI', 'URL', 'GGR', 'NGR', 'MTD', 'CSV', 'PDF', 'TOTP', '2FA'])

/**
 * A status word as the server sends it ("DISABLED", "PENDING_REVIEW") as people read it ("Disabled",
 * "Pending review"). For display only: what the page sends back (filters, mutations) stays the server's value.
 */
export function sentenceCase(value: string | null | undefined): string {
  if (!value) return ''
  if (value.toUpperCase() === 'P_L' || value.toUpperCase() === 'P&L') return 'P/L'
  const words = value.trim().split(/[\s_-]+/).filter(Boolean)
  return words.map((word, index) => {
    const upper = word.toUpperCase()
    if (KEEP.has(upper)) return upper
    const lower = word.toLowerCase()
    return index === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower
  }).join(' ')
}
