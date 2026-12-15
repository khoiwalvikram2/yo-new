/**
 * Polls the backend's match-odds snapshot for the markets on screen that the odds socket does not feed.
 *
 * The odds socket (the cric01 relay) only pushes markets active in cric01's own database, so events that only
 * this site imported never got a price and their rows showed nothing but locks (gamx, 2026-12-15). Every row
 * watches its market here; the rows due at the same moment go out as one request. A market the socket has pushed
 * recently is skipped, so the socket stays the source wherever it works.
 */
export type SnapshotMarket = Record<string, any> & { marketId: string }
type Listener = (market: SnapshotMarket) => void
type Watch = { listeners: Map<Listener, boolean>; due: number; busy: boolean; last?: SnapshotMarket }

export const LIVE_POLL_MS = 4_000
export const PREMATCH_POLL_MS = 30_000
/** A socket push this recent means the socket is feeding the market. */
export const SOCKET_FRESH_MS = 15_000
export const MAX_BATCH = 60
const RETRY_MS = 10_000
const TICK_MS = 1_000
/** New rows wait this long so the rows mounting together share a request. */
const FIRST_TICK_MS = 50

export function createMarketOddsPoller(deps: {
  fetchMarkets: (codes: string[]) => Promise<SnapshotMarket[]>
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (timer: unknown) => void
  isHidden?: () => boolean
}) {
  const now = deps.now ?? (() => Date.now())
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>))
  const isHidden = deps.isHidden ?? (() => typeof document !== 'undefined' && document.visibilityState === 'hidden')
  const watches = new Map<string, Watch>()
  const socketAt = new Map<string, number>()
  let timer: unknown = null
  let timerAt = Infinity

  const socketFresh = (code: string, at: number) => at - (socketAt.get(code) ?? -Infinity) < SOCKET_FRESH_MS
  const pollEvery = (watch: Watch) => ([...watch.listeners.values()].some(Boolean) ? LIVE_POLL_MS : PREMATCH_POLL_MS)

  function schedule(ms: number) {
    const at = now() + ms
    if (timer !== null && timerAt <= at) return
    if (timer !== null) clearTimer(timer)
    timerAt = at
    timer = setTimer(tick, ms)
  }

  function tick() {
    timer = null
    timerAt = Infinity
    if (watches.size === 0) return
    if (!isHidden()) {
      const at = now()
      const due = [...watches.entries()]
        .filter(([code, watch]) => !watch.busy && watch.due <= at && !socketFresh(code, at))
        .map(([code]) => code)
      for (let index = 0; index < due.length; index += MAX_BATCH) void request(due.slice(index, index + MAX_BATCH))
    }
    schedule(TICK_MS)
  }

  async function request(codes: string[]) {
    for (const code of codes) {
      const watch = watches.get(code)
      if (watch) watch.busy = true
    }
    let markets: SnapshotMarket[] | null = null
    try {
      markets = await deps.fetchMarkets(codes)
    } catch {
      markets = null
    }
    const at = now()
    const byCode = new Map<string, SnapshotMarket>()
    for (const market of markets ?? []) {
      if (market && typeof market === 'object' && market.marketId != null) byCode.set(String(market.marketId), market)
    }
    for (const code of codes) {
      const watch = watches.get(code)
      if (!watch) continue
      watch.busy = false
      watch.due = at + (markets ? pollEvery(watch) : RETRY_MS)
      const market = byCode.get(code)
      // The socket pushed while this request was out: its quote is the newer one.
      if (!market || socketFresh(code, at)) continue
      watch.last = market
      for (const listener of [...watch.listeners.keys()]) listener(market)
    }
  }

  return {
    /** Starts polling `code` for this row; the returned function stops it. `live` rows are asked more often. */
    watch(code: string, live: boolean, listener: Listener): () => void {
      let watch = watches.get(code)
      if (!watch) {
        watch = { listeners: new Map(), due: now(), busy: false }
        watches.set(code, watch)
      } else if (watch.last) {
        listener(watch.last)
      }
      watch.listeners.set(listener, live)
      if (live) watch.due = Math.min(watch.due, now() + LIVE_POLL_MS)
      schedule(FIRST_TICK_MS)
      return () => {
        const current = watches.get(code)
        if (!current) return
        current.listeners.delete(listener)
        if (current.listeners.size === 0) {
          watches.delete(code)
          socketAt.delete(code)
        }
      }
    },
    /** The socket delivered this market: the poller leaves it alone while pushes keep coming. */
    noteSocket(code: string) {
      if (watches.has(code)) socketAt.set(code, now())
    },
  }
}
