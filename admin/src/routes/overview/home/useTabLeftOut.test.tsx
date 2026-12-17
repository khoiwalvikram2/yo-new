/**
 * The Details and Financial tabs in "All whitelabels" mode name the whitelabels their figures leave out, from the
 * answers their own cards fetched: the period KPIs, the operations sections (Details) and the daily money
 * (Financial). Nothing is asked twice: the hook reads those answers from the cache.
 */
import { afterEach, describe, test } from 'vitest'
import assert from 'node:assert/strict'
import type { ReactNode } from 'react'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable, useQuery } from '@apollo/client'
import type { DocumentNode, FieldNode, OperationDefinitionNode } from 'graphql'
import { useDashboardStore } from '@/state/dashboardStore'
import { DASHBOARD_FINANCIAL_SERIES_QUERY, DASHBOARD_OPERATIONS_QUERY } from '../graphql'
import { useTabLeftOut } from './useTabLeftOut'

afterEach(cleanup)

const RANGE = { dateFrom: '2026-10-22T18:30:00.000Z', dateTo: '2026-10-29T18:29:59.999Z' }

/** The reply to a document: every field it asks of its root field, 0 (no days), and this leftOut. */
function reply(doc: DocumentNode, typename: string, leftOut: string[], unread: string[] = []) {
  const root = (doc.definitions[0] as OperationDefinitionNode).selectionSet.selections[0] as FieldNode
  const fields = (root.selectionSet?.selections ?? []).map((field) => (field as FieldNode).name.value)
  const lists = fields.includes('unread') ? { leftOut, unread } : { leftOut }
  return { [root.name.value]: { __typename: typename, ...Object.fromEntries(fields.map((f) => [f, f === 'days' ? [] : 0])), ...lists } }
}

function render(
  tab: string,
  kpis: { leftOut?: string[]; unread?: string[] } | undefined,
  replies: Record<string, object>,
  charts: Array<{ leftOut?: string[]; unread?: string[] }> = [],
) {
  useDashboardStore.setState({ getDateRangeForQuery: () => RANGE } as never)
  const asked: string[] = []
  const link = new ApolloLink((operation) => new Observable((observer) => {
    asked.push(operation.operationName)
    const timer = setTimeout(() => { observer.next({ data: replies[operation.operationName] ?? {} }); observer.complete() }, 1)
    return () => clearTimeout(timer)
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  const wrapper = ({ children }: { children: ReactNode }) => <ApolloProvider client={client}>{children}</ApolloProvider>
  // The tab's own cards ask for their answers (OperationsSections on Details, FinancialTab on Financial).
  const hook = renderHook(() => {
    useQuery(DASHBOARD_OPERATIONS_QUERY, { variables: { dateRange: RANGE }, skip: tab !== 'details' })
    useQuery(DASHBOARD_FINANCIAL_SERIES_QUERY, { variables: { dateRange: RANGE }, skip: tab !== 'financial' })
    return useTabLeftOut(tab, kpis, charts)
  }, { wrapper })
  return { hook, asked }
}

describe('useTabLeftOut', () => {
  test('Details: the whitelabels the KPIs and the operations sections leave out, each named once', async () => {
    const { hook, asked } = render('details', { leftOut: ['Demo Club'] }, {
      DashboardOperations: reply(DASHBOARD_OPERATIONS_QUERY, 'DashboardOperations', ['Royal Bet', 'Demo Club']),
    })
    await waitFor(() => assert.deepEqual(hook.result.current.leftOut, ['Demo Club', 'Royal Bet']))
    assert.deepEqual(asked, ['DashboardOperations'])
  })

  test('Financial: the whitelabels the KPIs and the daily money leave out', async () => {
    const { hook, asked } = render('financial', { leftOut: [] }, {
      DashboardFinancialSeries: reply(DASHBOARD_FINANCIAL_SERIES_QUERY, 'DashboardTrendSeries', ['Royal Bet']),
    })
    await waitFor(() => assert.deepEqual(hook.result.current.leftOut, ['Royal Bet']))
    assert.deepEqual(asked, ['DashboardFinancialSeries'])
  })

  test('the parts the tab\'s figures could not read: the KPIs\' on Details, and the daily money\'s too on Financial', async () => {
    const details = render('details', { leftOut: [], unread: ['Sports'] }, {})
    assert.deepEqual(details.hook.result.current.unread, ['Sports'])
    const financial = render('financial', { leftOut: [], unread: ['Commission'] }, {
      DashboardFinancialSeries: reply(DASHBOARD_FINANCIAL_SERIES_QUERY, 'DashboardTrendSeries', [], ['Bonus', 'Commission']),
    })
    await waitFor(() => assert.deepEqual(financial.hook.result.current.unread, ['Commission', 'Bonus']))
  })

  test('the KPIs alone until the cards have answered', () => {
    const { hook } = render('details', { leftOut: ['Demo Club'] }, {})
    assert.deepEqual(hook.result.current, { leftOut: ['Demo Club'], unread: [] })
  })

  test('Details: also what the tab\'s charts report for their own windows (sparklines, Revenue), each named once', () => {
    const { hook } = render('details', { leftOut: ['Demo Club'], unread: [] }, {}, [
      { leftOut: ['Royal Bet', 'Demo Club'], unread: [] },
      { leftOut: [], unread: ['Bonus'] },
    ])
    assert.deepEqual(hook.result.current, { leftOut: ['Demo Club', 'Royal Bet'], unread: ['Bonus'] })
  })

  test('nothing on a tab whose figures are not added per whitelabel', () => {
    const { hook, asked } = render('players', { leftOut: ['Demo Club'], unread: ['Sports'] }, {}, [{ leftOut: ['Royal Bet'], unread: ['Bonus'] }])
    assert.deepEqual(hook.result.current, { leftOut: [], unread: [] })
    assert.deepEqual(asked, [])
  })
})
