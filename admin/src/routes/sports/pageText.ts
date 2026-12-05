/* Text the sports, live analysis and bet list pages share for the page grammar: status words as the page shows
   them, the toolbar's second line and the pagination summary. Display only: what the server sends and what a
   filter sends back stay as they are. */

/** "DISABLED" → "Disabled", "in_play" → "In play": the first letter capital, the rest lower case. */
export function sentenceCase(value: string | null | undefined): string {
  const words = String(value ?? '').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : ''
}

/** The toolbar's small line: the section, then the page's count ("Gaming · 133 bets"). */
export function toolbarLine(section: string | null | undefined, count: string | null | undefined): string | undefined {
  const line = [section, count].filter(Boolean).join(' · ')
  return line || undefined
}

/** "1–50 of 1,234" in place of "Showing 1–50 of 1,234 bets". */
export function rangeSummary({ range, total }: { range: string; total: number }): string {
  return `${range} of ${total.toLocaleString('en-US')}`
}
