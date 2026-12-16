import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { IconPoint } from '@tabler/icons-react'
import type { ShellRow, ShellSection } from '../shellTypes'
import { MoreMenu } from './MoreMenu'
import { environmentLabel } from './environmentLabel'

const env = vi.hoisted(() => ({ isAgent: false, bells: true, panelOpen: [] as boolean[] }))

vi.mock('@/shared/core/authStore', () => ({
  useAuthStore: (select: (s: unknown) => unknown) => select({ user: { id: 'u1' }, isAgent: () => env.isAgent }),
}))
vi.mock('@/shared/core/uiStore', () => ({
  useUIStore: (select: (s: unknown) => unknown) => select({ tenant: 't', directorMode: 'core', selectedWhitelabelId: null }),
}))
vi.mock('../topbar/useTopbarRoles', () => ({ useTopbarRoles: () => ({ showGeneralBell: env.bells, showTaskBell: env.bells }) }))
vi.mock('../topbar/useNotificationBell', () => ({ useNotificationBell: () => ({}) }))
vi.mock('../ToolRail', () => ({ FavouritesPanel: () => <div>favourites panel</div> }))
vi.mock('@/modules/aiAssistant/AiAssistantPanel', () => ({
  AiAssistantPanel: ({ open }: { open: boolean }) => { env.panelOpen.push(open); return <div data-testid="assistant" data-open={String(open)} /> },
}))

afterEach(() => { cleanup(); env.isAgent = false; env.bells = true; env.panelOpen = [] })

function row(to: string, label: string): ShellRow {
  return { id: to, sectionKey: 's', sectionTitle: 'S', to, label, icon: IconPoint, keywords: [], badgeKey: null }
}
function sectionOf(rows: ShellRow[]): ShellSection {
  return { key: 's', title: 'S', subtitle: null, icon: IconPoint, badgeKey: null, entries: rows.map((r) => ({ kind: 'row', row: r })), rows }
}

function open(sections: ShellSection[]) {
  render(<MemoryRouter><MoreMenu sections={sections} activeTo={null} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
}

describe('MoreMenu', () => {
  test('offers the Export center only when the user\'s navigation has it', () => {
    open([sectionOf([row('/reporting/exports', 'Export center')])])
    assert.ok(screen.queryByRole('menuitem', { name: 'Export center' }) !== null)
    cleanup()
    open([sectionOf([row('/bets', 'Bets')])])
    assert.ok(screen.queryByRole('menuitem', { name: 'Export center' }) === null)
  })

  test('keeps the assistant mounted while closed, so closing keeps its conversation', () => {
    open([])
    assert.equal(screen.getByTestId('assistant').getAttribute('data-open'), 'false')
  })

  test('has no assistant for an agent', () => {
    env.isAgent = true
    open([])
    assert.ok(screen.queryByTestId('assistant') === null)
  })

  test('opens the favourites panel', () => {
    open([])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Favourites' }))
    assert.ok(screen.queryByText('favourites panel') !== null)
  })

  test('no separator leads the menu when no live tool is shown', () => {
    env.isAgent = true
    env.bells = false
    open([])
    assert.equal(screen.queryAllByRole('separator').length, 0)
  })
})

describe('environmentLabel', () => {
  test('says nothing in production and a plain word elsewhere', () => {
    assert.equal(environmentLabel('production'), '')
    assert.equal(environmentLabel('staging'), 'Staging')
    assert.equal(environmentLabel('development'), 'Local')
  })
})
