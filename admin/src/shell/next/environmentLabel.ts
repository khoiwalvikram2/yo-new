/** A human label for where the app runs; nothing in production. */
export function environmentLabel(mode: string): string {
  if (mode === 'production') return ''
  return mode === 'staging' ? 'Staging' : 'Local'
}
