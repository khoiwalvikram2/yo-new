/**
 * The figures of the daily 'bonuses' reporting snapshot (reportingSnapshotService.ts generateBonusesSnapshot), from
 * the day's bonus_awards aggregate (cards awarded that day, by status):
 *  - bonusIssued: amounts of cards still pending or active;
 *  - bonusRedeemed: amounts of completed cards;
 *  - bonusLiability: what is still owed on those cards.
 */
export type BonusSnapshotAggregate = {
  /** Sum of amounts of pending + active cards. */
  totalIssued: unknown
  /** Sum of amounts of completed cards. */
  totalRedeemed: unknown
  /** Sum of amounts of expired cards. */
  totalExpired: unknown
  /** Sum of amounts of pending + active cards: the ones still owed. */
  totalOutstanding: unknown
}

export type BonusSnapshotFigures = { bonusIssued: number; bonusRedeemed: number; bonusLiability: number }

const num = (v: unknown) => Number(v) || 0

/**
 * The liability is the pending + active amounts (owner, 2026-12-12). It was issued - redeemed - expired, but issued
 * already counts only pending + active cards, so completed and expired amounts were taken off twice. Expired cards
 * owe nothing and are not reported here.
 */
export function bonusSnapshotFigures(agg: BonusSnapshotAggregate): BonusSnapshotFigures {
  return {
    bonusIssued: num(agg.totalIssued),
    bonusRedeemed: num(agg.totalRedeemed),
    bonusLiability: Math.max(0, num(agg.totalOutstanding)),
  }
}
