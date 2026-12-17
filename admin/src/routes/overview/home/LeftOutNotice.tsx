import { Notice } from '@/ui/components/Notice'

/** "A", "A and B", "A, B and C". */
const listed = (names: string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/** "All whitelabels": one plain line naming the whitelabels the figures leave out (the server could not read them or
 *  convert their money), so a total is never taken for the whole platform. Nothing when none is left out. */
export function LeftOutNotice({ names, className }: { names: string[]; className?: string }) {
  if (names.length === 0) return null
  const their = names.length === 1 ? 'its' : 'their'
  return <Notice tone="warn" className={className}>{`Figures leave out ${listed(names)}: ${their} data could not be read or converted.`}</Notice>
}

