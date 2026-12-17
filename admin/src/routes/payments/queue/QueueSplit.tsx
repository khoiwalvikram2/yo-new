import type { ReactNode } from 'react'
import clsx from 'clsx'
import { Drawer } from '@/ui/components/Drawer'
import { usePhonePresentation } from '@/ui/components/usePhonePresentation'
import detailStyles from './detail.module.css'
import styles from './queue.module.css'

/** The open request in three parts: its head, its sections and its action bar (empty when there is nothing to do). */
export interface QueueDetail {
  /** "Withdrawal · #702": the sheet's title on a phone. */
  title: string
  head: ReactNode
  body: ReactNode
  foot: ReactNode
}

/** Layout "A · Split": the list on the left, the open request always beside it (sticky). On a phone the list fills the
 *  width and a tapped request opens in the kit Drawer, a bottom sheet there. */
export function QueueSplit({ list, detail, waiting, listEmpty = false, phoneOpen, onPhoneClose }: {
  list: ReactNode
  detail: QueueDetail | null
  /** Nothing on this tab and filter: the list's own empty card stands alone, with no "Nothing selected" beside it. */
  listEmpty?: boolean
  /** Pending requests in the whole queue: "Pick a request on the left." or "The queue is empty." */
  waiting: number
  phoneOpen: boolean
  onPhoneClose: () => void
}) {
  const phone = usePhonePresentation()
  if (listEmpty && !detail) return <>{list}</>
  return (
    <div className={styles.split}>
      {list}
      {phone ? (
        <Drawer open={phoneOpen && Boolean(detail)} onOpenChange={(open) => { if (!open) onPhoneClose() }} title={detail?.title ?? 'Request'}
          footer={detail?.foot ? <div className={clsx(detailStyles.foot, detailStyles.inSheet)}>{detail.foot}</div> : undefined}>
          {detail ? <>{detail.head}<div className={detailStyles.body}>{detail.body}</div></> : null}
        </Drawer>
      ) : (
        <section className={clsx(styles.card, styles.detail)} aria-label="Request">
          {detail ? (
            <>
              {detail.head}
              <div className={detailStyles.body}>{detail.body}</div>
              {detail.foot ? <div className={detailStyles.foot}>{detail.foot}</div> : null}
            </>
          ) : (
            <div className={styles.none}>
              <b>Nothing selected</b>
              <span>{waiting ? 'Pick a request on the left.' : 'The queue is empty.'}</span>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
