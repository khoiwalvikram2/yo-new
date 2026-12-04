import type { HTMLAttributes, ReactNode } from 'react'
import { IconAlertTriangle, IconCircleCheck, IconCircleX, IconClock, IconMinus, IconRefresh } from '@tabler/icons-react'
import clsx from 'clsx'
import { strokeFor } from './icons'
import styles from './StatusPill.module.css'

/** Semantic status tones. The visible label, never this tone, carries the meaning. */
export type StatusPillTone = 'ok' | 'neg' | 'warn' | 'info' | 'neutral' | 'muted'

const TONES_BY_STATUS: Readonly<Record<string, StatusPillTone>> = {
  pending: 'neutral',

  approved: 'ok',
  completed: 'ok',
  active: 'ok',
  enabled: 'ok',
  settled: 'ok',
  ready: 'ok',
  visible: 'ok',
  matched: 'ok',
  verified: 'ok',
  paid: 'ok',

  rejected: 'neg',
  failed: 'neg',
  suspended: 'neg',
  blocked: 'neg',

  live: 'info',
  processing: 'info',
  open: 'info',
  inplay: 'info',
  scheduled: 'info',
  test: 'info',

  cancelled: 'muted',
  disabled: 'muted',
  paused: 'muted',
  ended: 'muted',
  expired: 'muted',
  draft: 'muted',
  hidden: 'muted',
  unmatched: 'muted',
}

const ICON_SIZE = 14
const DEFAULT_ICONS: Readonly<Record<StatusPillTone, ReactNode>> = {
  ok: <IconCircleCheck size={ICON_SIZE} stroke={strokeFor(ICON_SIZE)} />,
  neg: <IconCircleX size={ICON_SIZE} stroke={strokeFor(ICON_SIZE)} />,
  warn: <IconAlertTriangle size={ICON_SIZE} stroke={strokeFor(ICON_SIZE)} />,
  info: <IconRefresh size={ICON_SIZE} stroke={strokeFor(ICON_SIZE)} />,
  neutral: <IconClock size={ICON_SIZE} stroke={strokeFor(ICON_SIZE)} />,
  muted: <IconMinus size={ICON_SIZE} stroke={strokeFor(ICON_SIZE)} />,
}

/**
 * Maps every status family named by the page-migration design to a semantic tone.
 *
 * Values are case-insensitive and separators are ignored so API spellings such as
 * `IN_PLAY` resolve to the design's `inplay` entry. Unknown values stay neutral.
 */
const statusKey = (status: string) => status.trim().toLocaleLowerCase('en-US').replace(/[^a-z0-9]+/g, '')

// The public design contract exports this pure mapper beside the component.
// eslint-disable-next-line react-refresh/only-export-components
export function toneForStatus(status: string): StatusPillTone {
  return TONES_BY_STATUS[statusKey(status)] ?? 'neutral'
}

/** Tones whose icon says something about any label: done, failed, caution. */
const SAYS_STATUS: ReadonlySet<StatusPillTone> = new Set(['ok', 'neg', 'warn'])

export interface StatusPillProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** Visible status label. Colour is never the only carrier of meaning. */
  children: ReactNode
  /** Used to derive a tone when `tone` is omitted. */
  status?: string
  /** Explicitly overrides the status-derived tone. @default status-derived or 'neutral' */
  tone?: StatusPillTone
  /**
   * Decorative leading glyph; `false` or `null` shows none. Omitted, the tone's own icon shows when the pill
   * is a status: the tone is ok, neg or warn, or `status` is a known status word. A label (no status, an
   * unknown word, or a neutral, info or muted tone) shows none, so a clock never sits beside "UPI".
   */
  icon?: ReactNode
}

/** A compact, non-interactive semantic status label. */
export function StatusPill({
  children,
  status,
  tone,
  icon,
  className,
  ...rest
}: StatusPillProps) {
  const resolvedTone = tone ?? (status === undefined ? 'neutral' : toneForStatus(status))
  const isStatus = SAYS_STATUS.has(resolvedTone) || (status !== undefined && Object.hasOwn(TONES_BY_STATUS, statusKey(status)))
  const glyph = icon === undefined ? (isStatus ? DEFAULT_ICONS[resolvedTone] : null) : icon

  return (
    <span {...rest} className={clsx(styles.pill, styles[resolvedTone], className)}>
      {glyph !== null && glyph !== false ? (
        <span className={styles.icon} aria-hidden="true">
          {glyph}
        </span>
      ) : null}
      <span className={styles.label}>{children}</span>
    </span>
  )
}
