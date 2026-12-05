/** The toolbar's second line for /matka/running: the nav group, then the pending sessions once the list has answered. */
export function runningLine(group: string | null | undefined, total: number | undefined): string | undefined {
  const count = total === undefined ? undefined : `${total.toLocaleString('en-US')} ${total === 1 ? 'session' : 'sessions'} pending`
  return [group, count].filter(Boolean).join(' · ') || undefined
}

/** A bet's status as the server sends it ("active", "PENDING") in sentence case for the page. */
export function betStatusLabel(status: string): string {
  const text = status.trim().replace(/_/g, ' ').toLowerCase()
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '—'
}
