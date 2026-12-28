import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CasinoCardItem } from '@/types'
import LobbyTile from './LobbyTile'
import { PAGE_SIZE } from './lobbyGrid'

type Section = { slug: string; name: string; items: CasinoCardItem[] }
type Props = { sections: Section[]; loading: boolean; onSeeAll: (slug: string) => void }

/** A row this full runs two lines; a shorter one stays on one line (two short lines would leave the row half empty). */
const TWO_ROW_MIN = 6
/** Skeleton tiles in a loading row: two lines of six. */
const SKELETON_TILES = 12

const rowId = (slug: string) => `lobby-row-${slug}`

function scrollRow(slug: string, direction: 1 | -1) {
  const row = document.getElementById(rowId(slug))
  if (!row) return
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  row.scrollBy({ left: direction * row.clientWidth, behavior: reduce ? 'auto' : 'smooth' })
}

/**
 * The All tab: one section a category, as the lobby showed them before D (owner 2026-12-28, "jaise phle category waise
 * game show hote the"). Each section has the category name, See All (opens that category's tab, with Load more) and
 * arrows, over two lines of games that scroll sideways together. While categories are still answering, skeleton rows
 * hold the space under the ones that are in.
 */
export default function LobbyShelves({ sections, loading, onSeeAll }: Props) {
  const { t } = useTranslation()
  return (
    <div className="nova-lobby-shelves" aria-busy={loading || undefined}>
      {sections.map(section => {
        const items = section.items.slice(0, PAGE_SIZE)
        return (
          <section key={section.slug} className="nova-lobby-shelf" aria-labelledby={`lobby-shelf-${section.slug}`}>
            <header className="nova-lobby-shelf-head">
              <h2 id={`lobby-shelf-${section.slug}`}>{section.name}</h2>
              <button type="button" className="nova-lobby-link" onClick={() => onSeeAll(section.slug)}>{t('exchangeHome.seeAll', { defaultValue: 'See All' })}</button>
              <span className="nova-lobby-arrows">
                <button type="button" aria-label={t('nova.scrollLeft')} aria-controls={rowId(section.slug)} onClick={() => scrollRow(section.slug, -1)}><ChevronLeft aria-hidden="true" /></button>
                <button type="button" aria-label={t('nova.scrollRight')} aria-controls={rowId(section.slug)} onClick={() => scrollRow(section.slug, 1)}><ChevronRight aria-hidden="true" /></button>
              </span>
            </header>
            <div id={rowId(section.slug)} className={`nova-lobby-row${items.length >= TWO_ROW_MIN ? ' is-two-row' : ''}`}>
              {items.map((item, index) => <LobbyTile key={item.gameId ?? `${item.title}-${index}`} item={item} />)}
            </div>
          </section>
        )
      })}
      {loading && Array.from({ length: sections.length > 0 ? 1 : 3 }, (_, index) => (
        <div key={index} className="nova-lobby-shelf is-skeleton" aria-hidden="true">
          <div className="nova-lobby-shelf-bar" />
          <div className="nova-lobby-row is-two-row">
            {Array.from({ length: SKELETON_TILES }, (_, tile) => <span key={tile} className="nova-ex-tile is-skeleton" />)}
          </div>
        </div>
      ))}
    </div>
  )
}
