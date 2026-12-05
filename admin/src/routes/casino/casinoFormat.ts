/* Copy the casino pages share on screen. Only what is shown changes: what the server sends and what a filter
   sends back stay as they are. */

/** The toolbar's second line: the section, then the count once it is known ("Gaming · 8 games"). */
export function countLine(section: string | null, count: number | undefined, one: string, many: string): string | undefined {
  const counted = count === undefined ? null : `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
  return [section, counted].filter(Boolean).join(' · ') || undefined
}

/** The pagination's summary without the filler: "1–8 of 8". */
export function rangeSummary({ range, total }: { range: string; total: number }): string {
  return `${range} of ${total.toLocaleString('en-US')}`
}
