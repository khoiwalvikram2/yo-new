/**
 * One category per game type on the Live Casino tab (owner 2026-12-28: "live and bina live wale sare milakar ek hi
 * category hone chahiye ... Live roulette and Roulette name se do category hai but hme sirf ek Roulette name se").
 *
 * The admin and the player panels show the live_casino and casino tabs as one Live Casino tab (admin-backend
 * liveCasinoTab.ts), so the generator's twin categories ("Live Roulette" beside "Roulette") read as duplicates. Live
 * tables now join the casino category of their game type, and a live category with no casino twin keeps its slug but
 * loses "Live" from its name. The category generator (admin-backend casinoRepo / qtechCategoryTemplate) and the
 * one-off data merge (scripts/mergeLiveCasinoCategories.ts) both read these lists. Pure: no database access.
 */
export type LiveMergeMainCategory = 'live_casino' | 'casino' | 'slots'

/** A live category slug, the casino category slug its games join, and that category's name. */
export const LIVE_CATEGORY_TWINS: ReadonlyArray<{ live: string; casino: string; name: string }> = [
  { live: 'live-roulette', casino: 'roulette', name: 'Roulette' },
  { live: 'live-blackjack', casino: 'blackjack', name: 'Blackjack' },
  { live: 'live-baccarat', casino: 'baccarat', name: 'Baccarat' },
  { live: 'live-poker', casino: 'poker', name: 'Poker' },
  { live: 'live-others', casino: 'others', name: 'More Games' },
]

/** Live categories with no casino twin: the same slug, the name without "Live". */
export const LIVE_CATEGORY_PLAIN_NAMES: Readonly<Record<string, string>> = {
  'live-game-shows': 'Game Shows',
  'live-teen-patti': 'Teen Patti',
  'live-andar-bahar': 'Andar Bahar',
  'live-dragon-tiger': 'Dragon Tiger',
  'live-sic-bo': 'Sic Bo',
}

const TWIN_BY_LIVE = new Map(LIVE_CATEGORY_TWINS.map((twin) => [twin.live, twin]))
const LIVE_TAB: ReadonlySet<LiveMergeMainCategory> = new Set(['live_casino', 'casino'])

/** The `tab:slug` of the category a game the mapper filed under `slug` in its own tab belongs to. */
export function mergedCategoryKey(mainCategory: LiveMergeMainCategory, slug: string): string {
  const twin = mainCategory === 'live_casino' ? TWIN_BY_LIVE.get(slug) : undefined
  return twin ? `casino:${twin.casino}` : `${mainCategory}:${slug}`
}

/**
 * A generator template with one category per game type: a live twin is dropped when the template has its casino
 * category, else it becomes that category (so its games still land); the other live categories lose "Live".
 * Returns a new array; the input is not changed.
 */
export function mergeLiveTemplate<T extends { mainCategory: LiveMergeMainCategory; slug: string; name: string }>(template: readonly T[]): T[] {
  const has = new Set(template.map((entry) => `${entry.mainCategory}:${entry.slug}`))
  const out: T[] = []
  const seen = new Set<string>()
  for (const entry of template) {
    let next: T = entry
    const twin = entry.mainCategory === 'live_casino' ? TWIN_BY_LIVE.get(entry.slug) : undefined
    if (twin) {
      if (has.has(`casino:${twin.casino}`)) continue
      next = { ...entry, mainCategory: 'casino', slug: twin.casino, name: twin.name }
    } else if (entry.mainCategory === 'live_casino' && LIVE_CATEGORY_PLAIN_NAMES[entry.slug]) {
      next = { ...entry, name: LIVE_CATEGORY_PLAIN_NAMES[entry.slug] }
    }
    const key = `${next.mainCategory}:${next.slug}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(next)
  }
  return out
}

/** One tenant category as the data merge reads it, with its games in their order. */
export type MergeCategoryRow = {
  id: number
  mainCategory: LiveMergeMainCategory
  type: string
  slug: string
  name: string
  order: number | null
  gameIds: number[]
  /** Shown to players; missing means on. */
  isActive?: boolean
}

export type LiveCategoryMergePlan = {
  /** Live twins whose games join their casino category; `from` is deleted after. */
  merges: Array<{ from: MergeCategoryRow; into: MergeCategoryRow; moveGameIds: number[]; alreadyIn: number }>
  /** Categories that keep their slug and games and take a name without "Live". */
  renames: Array<{ category: MergeCategoryRow; name: string }>
  /** Extra Live Casino tab lounges with no games (the tab keeps one lounge). */
  removeEmptyLounges: MergeCategoryRow[]
  /** What the plan left alone, and why. */
  skipped: string[]
}

const label = (row: MergeCategoryRow) => `${row.name} (${row.slug})`
const isOn = (row: MergeCategoryRow) => row.isActive !== false

/** What the data merge changes for one tenant's categories (any tabs; only the Live Casino tab is touched). */
export function planLiveCategoryMerge(rows: readonly MergeCategoryRow[]): LiveCategoryMergePlan {
  const tab = rows.filter((row) => LIVE_TAB.has(row.mainCategory))
  const general = tab.filter((row) => row.type !== 'lounge')
  const plan: LiveCategoryMergePlan = { merges: [], renames: [], removeEmptyLounges: [], skipped: [] }
  const mergedAway = new Set<number>()

  const rename = (category: MergeCategoryRow, name: string) => {
    if (category.name === name) return
    const taken = general.find((other) => other.id !== category.id && !mergedAway.has(other.id) && other.name.trim().toLowerCase() === name.toLowerCase())
    if (taken) {
      plan.skipped.push(`${label(category)} kept its name: "${name}" is already ${label(taken)}`)
      return
    }
    plan.renames.push({ category, name })
  }

  for (const category of general) {
    if (category.mainCategory !== 'live_casino') continue
    const twin = TWIN_BY_LIVE.get(category.slug)
    if (twin) {
      const candidates = general.filter((other) => other.id !== category.id && other.slug === twin.casino)
      const into = candidates.find((other) => other.mainCategory === 'casino') ?? candidates[0]
      if (into && isOn(category) && !isOn(into)) {
        plan.skipped.push(`${label(category)} left as is: ${label(into)} is switched off, so its tables would disappear for players`)
      } else if (into) {
        const have = new Set(into.gameIds)
        const moveGameIds = [...new Set(category.gameIds)].filter((id) => !have.has(id))
        plan.merges.push({ from: category, into, moveGameIds, alreadyIn: new Set(category.gameIds).size - moveGameIds.length })
        mergedAway.add(category.id)
      } else {
        rename(category, twin.name)
      }
      continue
    }
    const plain = LIVE_CATEGORY_PLAIN_NAMES[category.slug]
    if (plain) rename(category, plain)
  }

  const lounges = tab.filter((row) => row.type === 'lounge')
  if (lounges.length > 1) {
    const [keep, ...extra] = [...lounges].sort((a, b) =>
      (b.gameIds.length - a.gameIds.length)
      || (Number(b.mainCategory === 'live_casino') - Number(a.mainCategory === 'live_casino'))
      || ((a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER))
      || (a.id - b.id))
    for (const lounge of extra) {
      if (lounge.gameIds.length === 0) plan.removeEmptyLounges.push(lounge)
      else plan.skipped.push(`a second lounge with games stays: ${label(lounge)} #${lounge.id} beside #${keep.id}`)
    }
  }
  return plan
}

export type LiveCategoryMergeApplied = { gamesMoved: number; categoriesDeleted: number; renamed: number; loungesRemoved: number }

/** The Live Casino tab before and after, and each change in plain words (no arrows: the owner pastes it into a shell). */
export function formatLiveCategoryMergeReport(result: {
  before: readonly MergeCategoryRow[]
  plan: LiveCategoryMergePlan
  applied: LiveCategoryMergeApplied
  after: readonly MergeCategoryRow[]
}): string[] {
  const { before, plan, applied, after } = result
  const lines: string[] = []
  const tab = (title: string, rows: readonly MergeCategoryRow[]) => {
    const onTab = rows.filter((r) => LIVE_TAB.has(r.mainCategory))
    lines.push('', `${title} (${onTab.length} categories)`)
    for (const r of onTab) {
      lines.push(`  ${r.name.padEnd(22)} ${r.slug.padEnd(20)} ${r.mainCategory.padEnd(12)} ${String(r.gameIds.length).padStart(4)} games  #${r.id}${isOn(r) ? '' : '  off'}`)
    }
  }
  tab('Live Casino tab now', before)
  lines.push('', 'Changes')
  for (const m of plan.merges) {
    lines.push(`  merge   ${m.from.name} (${m.from.gameIds.length} games) into ${m.into.name} (${m.into.gameIds.length} games): ${m.moveGameIds.length} added, ${m.alreadyIn} already there; ${m.from.name} is deleted`)
  }
  for (const r of plan.renames) lines.push(`  rename  ${r.category.name} to ${r.name} (same games)`)
  for (const l of plan.removeEmptyLounges) lines.push(`  remove  empty ${l.name} on ${l.mainCategory} #${l.id} (the other lounge keeps its games)`)
  for (const s of plan.skipped) lines.push(`  skipped ${s}`)
  if (!plan.merges.length && !plan.renames.length && !plan.removeEmptyLounges.length) lines.push('  nothing to change')
  lines.push('', `Result: ${applied.gamesMoved} games moved, ${applied.categoriesDeleted} categories merged away, ${applied.renamed} renamed, ${applied.loungesRemoved} empty lounges removed`)
  tab('Live Casino tab after', after)
  return lines
}
