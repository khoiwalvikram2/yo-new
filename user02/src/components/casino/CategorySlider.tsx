import type { CasinoCardItem } from '@/types'
import LobbyTile from './LobbyTile'

type Props = { items: CasinoCardItem[]; catId: string }

/** Tiles in one category row; See All opens the rest. */
export const SLIDER_LIMIT = 24
/** A row this full runs two lines; a shorter one stays on one line (two short columns would leave the row half empty). */
export const TWO_ROW_MIN = 6

/** One category row, flush under the category bar: two lines of tiles that scroll sideways together (owner 2026-12-05),
 *  filled column by column so the first games open the row. The bar's arrows scroll it by id (`slider-<catId>`). */
export default function CategorySlider({ items, catId }: Props) {
  const shown = items.slice(0, SLIDER_LIMIT)
  const twoRow = shown.length >= TWO_ROW_MIN
  return <div id={`slider-${catId}`} className={`nova-ex-strip-track nova-lobby-track${twoRow ? ' is-two-row' : ''}`}>
    {shown.map((item, index) => <LobbyTile key={`${catId}-${item.gameId ?? item.title}-${index}`} item={item} />)}
  </div>
}
