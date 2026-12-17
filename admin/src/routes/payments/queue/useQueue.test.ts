import assert from 'node:assert/strict'
import { act, renderHook } from '@testing-library/react'
import { describe, test } from 'vitest'
import { useQueueSelection } from './useQueue'

const rows = [{ id: 'a' }, { id: 'b' }]
const setup = () => renderHook(() => useQueueSelection({ rows, loading: false, isOpen: () => true, page: 1, setPage: () => {} }))

describe('useQueueSelection: the phone sheet', () => {
  test('a deep link (hold with open) raises the sheet on the linked request', () => {
    const { result } = setup()
    act(() => result.current.hold({ id: 'z' }, true))
    assert.equal(result.current.selected?.id, 'z')
    assert.equal(result.current.phoneOpen, true)
  })

  test('holding the server answer after an action keeps the sheet as it was', () => {
    const { result } = setup()
    act(() => result.current.hold({ id: 'b' }))
    assert.equal(result.current.selected?.id, 'b')
    assert.equal(result.current.phoneOpen, false)
  })
})
