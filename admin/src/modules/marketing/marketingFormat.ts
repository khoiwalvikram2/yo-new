/** The toolbar's second line: the section, then the count ("Growth · 3 campaigns"); the count is left out until known. */
export function countLine(section: string | null, count: number | undefined, one: string, many: string): string | undefined {
  const counted = count === undefined ? null : `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
  return [section, counted].filter(Boolean).join(' · ') || undefined
}
