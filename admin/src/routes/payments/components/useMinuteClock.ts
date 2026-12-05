import { useEffect, useState } from 'react'

/** The time now, moved on once a minute, so a queue's waiting times keep counting while the page is open. */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}
