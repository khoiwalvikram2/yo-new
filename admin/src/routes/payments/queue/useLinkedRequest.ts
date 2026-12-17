import { useEffect, useRef } from 'react'
import { useQuery, type DocumentNode } from '@apollo/client'
import { useSearchParams } from 'react-router-dom'
import { toast } from '@/ui/components/toast'

/**
 * A task's link (?withdrawalId= / ?depositId=): the request is looked up by its id whatever its age or status and
 * handed to `onFound` once (the page opens it on its own status tab). The link is then dropped, so a refresh does not
 * open it again; a request that is not there is said so.
 */
export function useLinkedRequest<T extends { id: string }>({ param, query, itemsOf, noun, onFound }: {
  param: string
  query: DocumentNode
  itemsOf: (data: unknown) => readonly T[] | undefined
  noun: string
  onFound: (request: T) => void
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const linkedId = searchParams.get(param)?.trim() || null
  const { data, loading } = useQuery(query, {
    variables: { input: { id: linkedId, offset: 0, limit: 1 } },
    skip: !linkedId,
    fetchPolicy: 'network-only',
  })
  const handled = useRef<string | null>(null)
  const found = useRef(onFound)
  found.current = onFound

  useEffect(() => {
    if (!linkedId) { handled.current = null; return }
    if (loading || !data || handled.current === linkedId) return
    handled.current = linkedId
    const linked = (itemsOf(data) ?? []).find((item) => String(item.id) === linkedId)
    if (linked) found.current(linked)
    else toast({ message: `${noun} #${linkedId} was not found`, tone: 'warn' })
    setSearchParams((params) => {
      const next = new URLSearchParams(params)
      next.delete(param)
      return next
    }, { replace: true })
  }, [data, itemsOf, linkedId, loading, noun, param, setSearchParams])
}
