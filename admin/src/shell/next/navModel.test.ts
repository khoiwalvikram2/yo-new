/**
 * The new sidebar's model: the Pinned group, then at most six section groups whose sub-groups become small
 * headings. Built from the shell's sections (useShellNavigation), so roles, permissions and agent schemes
 * decide what shows exactly as they do in the old shell.
 */
import { test, describe, vi } from 'vitest'
import assert from 'node:assert/strict'
import { IconPoint } from '@tabler/icons-react'
import { navigationData } from '@/components/sidebar/navigationData'
import { getAgentNavigation } from '@/shared/core/navigationUtils'
import { toShellSections } from '../panelRows'
import type { ShellRow, ShellSection } from '../shellTypes'
import { NAV_GROUP_LIMIT, buildNavModel, currentRowId, groupOf, type NavGroup } from './navModel'

// navigationUtils imports uiStore, which loads the Apollo client at import time.
vi.mock('@/shared/core/uiStore', () => ({ useUIStore: { getState: () => ({ directorMode: 'core' }) } }))

function row(sectionKey: string, to: string, label: string, extra: Partial<ShellRow> = {}): ShellRow {
  return { id: `${sectionKey}|${to}|${to}`, sectionKey, sectionTitle: sectionKey, to, label, icon: IconPoint, keywords: [], badgeKey: null, ...extra }
}

function section(key: string, title: string, rows: ShellRow[], extra: Partial<ShellSection> = {}): ShellSection {
  return { key, title, subtitle: null, icon: IconPoint, badgeKey: null, entries: rows.map((r) => ({ kind: 'row', row: r })), rows, ...extra }
}

const labels = (group: NavGroup) => group.entries.map((entry) => (entry.kind === 'row' ? entry.row.label : `# ${entry.label}`))

describe('buildNavModel with the real navigation', () => {
  const model = buildNavModel(toShellSections(navigationData), [])

  test('pins Dashboard, Withdrawals, Deposits, Players and Sports, in that order', () => {
    assert.deepEqual(model.pinned.map((r) => [r.label, r.to]), [
      ['Dashboard', '/overview'],
      ['Withdrawals', '/payments/withdrawal-requests'],
      ['Deposits', '/payments/deposits'],
      ['Players', '/players'],
      ['Sports', '/sports/events'],
    ])
  })

  test('has at most six groups, named like the mockup, in the navigation order', () => {
    assert.ok(model.groups.length <= NAV_GROUP_LIMIT)
    assert.deepEqual(model.groups.map((g) => g.title), ['Gaming', 'People', 'Growth', 'Finance', 'Reports', 'System'])
  })

  test('the dashboard lives in Pinned only, not at the top of Gaming', () => {
    const gaming = model.groups.find((g) => g.key === 'trading')
    assert.ok(gaming)
    assert.equal(gaming.entries.some((e) => e.kind === 'row' && e.row.to === '/overview'), false)
  })

  test('sub-groups become small headings followed by their rows', () => {
    const finance = model.groups.find((g) => g.key === 'finance')
    assert.ok(finance)
    assert.deepEqual(labels(finance).slice(0, 5), ['# Payments', 'Deposit Requests', 'Withdrawal Requests', 'Payout Account Approvals', 'Payment Methods'])
  })

  test('deposit and withdrawal rows carry their own counts; the Finance group keeps the payments total', () => {
    const byTo = (to: string) => model.groups.flatMap((g) => g.entries).find((e) => e.kind === 'row' && e.row.to === to)
    const deposits = byTo('/payments/deposits')
    const withdrawals = byTo('/payments/withdrawal-requests')
    assert.equal(deposits?.kind === 'row' && deposits.row.badgeKey, 'deposits')
    assert.equal(withdrawals?.kind === 'row' && withdrawals.row.badgeKey, 'withdrawals')
    assert.equal(model.pinned[1].badgeKey, 'withdrawals')
    assert.equal(model.pinned[2].badgeKey, 'deposits')
    assert.equal(model.groups.find((g) => g.key === 'finance')?.badgeKey, 'payments')
  })
})

describe('buildNavModel', () => {
  test("an agent's dashboard is pinned as Dashboard and pages the agent cannot open are not", () => {
    const sections = toShellSections(getAgentNavigation({ id: 'a', schemeType: 'CREDIT', allowedDomains: ['sports'], levelIndex: 1 }, ['sports']))
    const model = buildNavModel(sections, [])
    assert.deepEqual(model.pinned.map((r) => [r.label, r.to]), [['Dashboard', '/agent'], ['Players', '/players'], ['Sports', '/sports/events']])
  })

  test("adds the user's favourites to Pinned after the defaults, once each, with the page's own name", () => {
    const sections = [
      section('finance', 'Finance', [row('finance', '/payments/deposits', 'Deposit Requests'), row('finance', '/payments/methods', 'Payment Methods')]),
    ]
    const model = buildNavModel(sections, ['/payments/methods', '/payments/deposits/', '/gone'])
    assert.deepEqual(model.pinned.map((r) => r.label), ['Deposits', 'Payment Methods'])
  })

  test('folds groups past the sixth into the sixth, each under its own heading', () => {
    const sections = Array.from({ length: 8 }, (_, i) => section(`s${i}`, `S${i}`, [row(`s${i}`, `/p${i}`, `Page ${i}`)]))
    const model = buildNavModel(sections, [])
    assert.equal(model.groups.length, NAV_GROUP_LIMIT)
    assert.deepEqual(labels(model.groups[5]), ['Page 5', '# S6', 'Page 6', '# S7', 'Page 7'])
  })

  test('a section with only dashboard rows makes no group', () => {
    const sections = [section('overview', 'Analytics', [row('overview', '/overview', 'Overview')]), section('system', 'System', [row('system', '/audit', 'Audit')])]
    const model = buildNavModel(sections, [])
    assert.deepEqual(model.groups.map((g) => g.key), ['system'])
  })
})

describe('currentRowId and groupOf', () => {
  const sections = [section('finance', 'Finance', [row('finance', '/payments/deposits', 'Deposit Requests'), row('finance', '/payments/methods', 'Payment Methods')])]
  const model = buildNavModel(sections, [])

  test('the capsule goes on the Pinned row when Pinned is open, else on the open group row', () => {
    const pinnedId = model.pinned[0].id
    const groupRow = model.groups[0].entries[0]
    assert.equal(currentRowId(model, '/payments/deposits', new Set(['pinned', 'finance'])), pinnedId)
    assert.equal(currentRowId(model, '/payments/deposits', new Set(['finance'])), groupRow.kind === 'row' ? groupRow.row.id : null)
    assert.equal(currentRowId(model, '/payments/deposits', new Set()), null)
    assert.equal(currentRowId(model, null, new Set(['pinned', 'finance'])), null)
  })

  test('groupOf finds the group holding a page', () => {
    assert.equal(groupOf(model, '/payments/methods')?.key, 'finance')
    assert.equal(groupOf(model, '/nowhere'), undefined)
  })
})
