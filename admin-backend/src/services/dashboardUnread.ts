/**
 * The parts of one whitelabel's dashboard figures that could not be read, named plainly ("Sports", "Commission").
 *
 * A dashboard read that used to count a failure as 0 reports it here instead. The figure keeps its old fallback
 * (OverviewKPIs and the trend days have no null), the part is named (OverviewKPIs.unread,
 * DashboardTrendSeries.unread) and the client says so and hides the comparison pills. For one whitelabel the names
 * go to the client; in "All whitelabels" mode a whitelabel with an unread part is left out whole and named in
 * leftOut (orThrow), so no total adds "with X" and "without X". Every part is logged with the whitelabel's id and
 * the error.
 */

/** Every part a dashboard read can miss, in the order the client names them. */
export const UNREAD_PARTS = [
  'Sports',
  'Casino',
  'Matka',
  'Bonus',
  'Bonus GGR',
  'Commission',
  'Active players',
  'Agent settlements',
  'Player metrics',
  'Pending approvals',
] as const
export type UnreadPart = (typeof UNREAD_PARTS)[number]

export interface UnreadDetail {
  whitelabelId: string
  part: UnreadPart
  error: unknown
}

/** The server log line for a part that could not be read. */
export function warnUnread({ whitelabelId, part, error }: UnreadDetail): void {
  console.warn('[dashboard] could not read', {
    whitelabelId,
    part,
    error: error instanceof Error ? error.message : String(error),
  })
}

/** The parts one whitelabel's read missed. */
export class UnreadParts {
  private readonly parts = new Set<UnreadPart>()

  constructor(
    readonly whitelabelId: string,
    private readonly log: (detail: UnreadDetail) => void = warnUnread,
  ) {}

  /** Names `part` and logs why it could not be read. */
  add(part: UnreadPart, error: unknown): void {
    this.parts.add(part)
    this.log({ whitelabelId: this.whitelabelId, part, error })
  }

  /** The parts missed, in UNREAD_PARTS order. */
  list(): string[] {
    return UNREAD_PARTS.filter((part) => this.parts.has(part))
  }

  /** "All whitelabels": a whitelabel with a part missing is left out whole, so this rejects. */
  orThrow(): void {
    if (this.parts.size > 0) throw new Error(`${this.list().join(', ')} could not be read`)
  }
}

/** What `read` answers, or `fallback` with `part` named when it fails. */
export async function readOr<T>(read: () => Promise<T>, part: UnreadPart, fallback: T, unread: UnreadParts): Promise<T> {
  try {
    return await read()
  } catch (error) {
    unread.add(part, error)
    return fallback
  }
}

/** "A", "A and B", "A, B and C". */
export function listed(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
