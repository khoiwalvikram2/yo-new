import { useEffect, useMemo, useRef, useState } from 'react'
import { marketOddsPoller } from '@/lib/marketOddsFeed'

type Stamped = { payload: any; at: number }

/**
 * An odds-socket map with snapshot quotes added for `codes` (match-odds market codes).
 *
 * The odds socket only carries the relay's (cric01's) markets, so an event only this site imported had no prices
 * on its page (gamx, 2026-12-15). Each code is also polled (marketOddsPoller); for each code the quote that arrived
 * last is shown. Every other key of the socket map (fancy-, bookmaker- channels) passes through untouched.
 */
export function useMarketSnapshotOdds(socketMap: Record<string, any>, codes: string[], live: boolean) {
  const key = codes.join('|')
  const list = useMemo(() => (key ? key.split('|') : []), [key])
  const [polled, setPolled] = useState<Record<string, Stamped>>({})
  // When each socket payload first appeared, so a newer snapshot can replace an old socket quote and not the reverse.
  const socketSeen = useRef<Record<string, Stamped>>({})
  for (const code of list) {
    const payload = socketMap[code]
    if (payload !== undefined && socketSeen.current[code]?.payload !== payload) socketSeen.current[code] = { payload, at: Date.now() }
  }

  const noted = useRef<Record<string, unknown>>({})
  useEffect(() => {
    for (const code of list) {
      const payload = socketMap[code]
      if (payload === undefined || noted.current[code] === payload) continue
      noted.current[code] = payload
      marketOddsPoller.noteSocket(code)
    }
  }, [socketMap, list])

  useEffect(() => {
    const stops = list.map(code => marketOddsPoller.watch(code, live, market => {
      setPolled(prev => ({ ...prev, [code]: { payload: market, at: Date.now() } }))
    }))
    return () => stops.forEach(stop => stop())
  }, [list, live])

  return useMemo(() => {
    const merged: Record<string, any> = { ...socketMap }
    for (const code of list) {
      const fromSocket = socketSeen.current[code]
      const fromPoll = polled[code]
      if (fromPoll && (!fromSocket || fromPoll.at > fromSocket.at)) merged[code] = fromPoll.payload
    }
    return merged
  }, [socketMap, polled, list])
}
