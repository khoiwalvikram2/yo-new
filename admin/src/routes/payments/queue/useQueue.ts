import { useCallback, useEffect, useState } from 'react'
import { nextOpenAfter, QUEUE_PAGE_SIZE } from '../queueModel'

/** The list's page. Changing the tab, a filter, the search or the page size goes back to page 1. */
export function useQueuePaging(resetKey: string) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSizeState] = useState(QUEUE_PAGE_SIZE)
  const [seenKey, setSeenKey] = useState(resetKey)
  if (seenKey !== resetKey) {
    setSeenKey(resetKey)
    setPage(1)
  }
  return {
    page,
    pageSize,
    offset: (page - 1) * pageSize,
    setPage,
    setPageSize: (next: number) => { setPageSizeState(next); setPage(1) },
  }
}

/**
 * The request open on the right and, on a phone, whether its sheet is up. The open request is, in order: one held by
 * the page (a deep link, or the server's answer after an action), the row picked in the list, or, when none is picked,
 * the first row of the page (never the one just handled). A picked row that drops out of the list (another reviewer
 * took it) stays open as last seen; acting on it gets the server's current answer.
 */
export function useQueueSelection<T extends { id: string }>({ rows, loading, isOpen, page, setPage }: {
  rows: readonly T[]
  loading: boolean
  /** Still open for review: after an action the next open row opens. */
  isOpen: (row: T) => boolean
  page: number
  setPage: (page: number) => void
}) {
  // undefined: the first row; null: nothing (the queue was cleared); a string: that request
  const [selectedId, setSelectedId] = useState<string | null | undefined>(undefined)
  const [held, setHeld] = useState<T | null>(null)
  const [acted, setActed] = useState<string | null>(null)
  const [last, setLast] = useState<T | null>(null)
  const [phoneOpen, setPhoneOpen] = useState(false)
  const reset = useCallback(() => {
    setSelectedId(undefined)
    setHeld(null)
  }, [])

  // A page emptied by the last action (not the first page) steps back one and opens its first row.
  useEffect(() => {
    if (loading || rows.length > 0 || page <= 1) return
    setPage(page - 1)
    reset()
  }, [loading, page, reset, rows.length, setPage])

  const listed = typeof selectedId === 'string' ? rows.find((row) => row.id === selectedId) ?? null : null
  useEffect(() => { if (listed) setLast(listed) }, [listed])

  let selected: T | null = null
  if (held && held.id === selectedId) selected = held
  else if (typeof selectedId === 'string') selected = listed ?? (last?.id === selectedId ? last : null)
  else if (selectedId === undefined) selected = rows.find((row) => row.id !== acted) ?? null

  return {
    selected,
    /** A new tab, filter, search or page: its first row opens. */
    reset,
    phoneOpen: phoneOpen && Boolean(selected),
    closePhone: () => setPhoneOpen(false),
    /** A row picked in the list; on a phone its sheet opens. */
    select: (id: string) => { setSelectedId(id); setHeld(null); setActed(null); setPhoneOpen(true) },
    /** Show this version of the request (a deep link, the server's current row, a payout's new state). `open`: also
     *  raise its sheet on a phone, for a deep link, which the person came to see. */
    hold: (request: T, open = false) => { setHeld(request); setSelectedId(request.id); if (open) setPhoneOpen(true) },
    /** After Mark paid, Approve or Reject: the next open request on this page, else the first after the refetch. */
    advance: (actedId: string) => {
      const next = nextOpenAfter(rows, actedId, isOpen)
      setActed(actedId)
      setHeld(null)
      setSelectedId(next ? next.id : undefined)
      if (!next) setPhoneOpen(false)
    },
  }
}
