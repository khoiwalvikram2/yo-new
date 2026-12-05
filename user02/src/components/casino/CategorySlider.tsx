import type { CasinoCardItem } from '@/types'
import LobbyTile from './LobbyTile'
import type { RowShape } from './lobbyModel'

type Props = { items: CasinoCardItem[]; catId: string; shape?: RowShape }

/** Tiles in one category row; See All opens the rest. */
export const SLIDER_LIMIT = 24
/** A row this full runs two lines; a shorter one stays on one line (two short columns would leave the row half empty). */
export const TWO_ROW_MIN = 6

/** One category row, flush under the category bar: two lines of tiles that scroll sideways together (owner 2026-12-05),
 *  filled column by column so the first games open the row. The bar's arrows scroll it by id (`slider-<catId>`).
 *  Poster and wide rows (Featured Lounge, lobbyModel.rowShape) are taller cards on one line. */
export default function CategorySlider({ items, catId, shape = 'classic' }: Props) {
  const shown = items.slice(0, SLIDER_LIMIT)
  const twoRow = shape === 'classic' && shown.length >= TWO_ROW_MIN
  const shapeClass = shape === 'classic' ? '' : ` is-${shape}`
  return <div id={`slider-${catId}`} className={`nova-ex-strip-track nova-lobby-track${twoRow ? ' is-two-row' : ''}${shapeClass}`}>
    {shown.map((item, index) => <LobbyTile key={`${catId}-${item.gameId ?? item.title}-${index}`} item={item} />)}
  </div>
}
