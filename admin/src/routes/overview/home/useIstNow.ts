import { useEffect, useState } from 'react'
import { nowIST } from '@/shared/utils/date'

/** The IST clock, read again every 30 seconds while mounted: the date line's minute, and the day the charts end on. */
export function useIstNow() {
  const [now, setNow] = useState(() => nowIST())
  useEffect(() => {
    const id = window.setInterval(() => setNow(nowIST()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}
