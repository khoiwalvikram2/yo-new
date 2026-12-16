/** The toolbar's second line: the section, then the count ("Growth · 3 campaigns"); the count is left out until known. */
export function countLine(section: string | null, count: number | undefined, one: string, many: string): string | undefined {
  const counted = count === undefined ? null : `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
  return [section, counted].filter(Boolean).join(' · ') || undefined
}

/** A stored code in sentence case: "roll_over" and "ROLL_OVER" both read "Roll over"; empty reads "—". */
export function codeText(code: string | null | undefined): string {
  const words = (code ?? '').replace(/_/g, ' ').trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '—'
}
