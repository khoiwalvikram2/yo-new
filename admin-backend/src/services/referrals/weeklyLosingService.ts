import { getReferralRulesByProgramDb } from '@src/repos/referrals/referralsRepo.js'
import {
  listReferralProgramsForLosingDb,
  listConfirmedPlayerReferralsDb,
  refereeWeekPlDb,
  refereeOpenBetsDb,
  paidWeeklyLosingKeysDb,
  insertWeeklyLosingEarningDb,
} from '@src/repos/referrals/weeklyLosingRepo.js'
import { getModulesOff } from '@src/domains/common/moduleAccess.js'
import { getWhitelabelCurrency } from '@src/shared/whitelabelConfig.js'
import { creditPlayerIdsAmong } from './creditBeneficiaries.js'
import { settlementService } from './settlementService.js'
import {
  completedIstWeeks,
  losingDomains,
  losingRulesInForce,
  losingReward,
  ruleCoversWeek,
  rulePercent,
  weekDecision,
  weeklyLossBase,
  type LosingRuleType,
} from './weeklyLosing.js'

/**
 * The Weekly Losing referral job (owner 2026-12-14; rules in weeklyLosing.ts). Run once a day (weeklyLosingScheduler):
 * for each program with Casino, Sports or Total Losing in force, it looks at the last WEEKLY_LOSING_LOOKBACK_WEEKS
 * completed Monday-to-Monday IST weeks and, for each player a player referred, writes the direct referrer's earning for
 * a week the referee lost, then pays it through the referral settlement (Cash, Bonus or Split, as the rule says).
 *
 *   - A week whose bets in the rule's products are still open waits, until the oldest week looked at, which pays on
 *     what has settled by then.
 *   - Each rule, referee and week is paid once (unique index, 0032): re-running, or two servers, pays nothing more.
 *   - A rule pays only weeks that ended after it was made; a credit player earns nothing (credit D/W chips, decision 7);
 *     a whitelabel with referrals switched off is skipped.
 */
export const WEEKLY_LOSING_LOOKBACK_WEEKS = 2

export interface WeeklyLosingRunStats {
  programs: number
  paid: number
  deferred: number
  creditSkipped: number
  errors: number
}

export async function runReferralWeeklyLosing(options: { now?: Date; tenant?: string } = {}): Promise<WeeklyLosingRunStats> {
  const now = options.now ?? new Date()
  const stats: WeeklyLosingRunStats = { programs: 0, paid: 0, deferred: 0, creditSkipped: 0, errors: 0 }
  const programs = await listReferralProgramsForLosingDb(options.tenant)

  for (const program of programs) {
    const tenant = program.tenant
    try {
      if ((await getModulesOff(tenant)).includes('referrals')) continue
      const rules = losingRulesInForce(await getReferralRulesByProgramDb(program.id, tenant), (program.enabledModes ?? []) as string[])
      if (rules.length === 0) continue
      const referrals = await listConfirmedPlayerReferralsDb(tenant)
      if (referrals.length === 0) continue
      stats.programs++

      const refereeIds = [...new Set(referrals.map((r) => r.refereeId))]
      const creditReferrers = await creditPlayerIdsAmong(tenant, [...new Set(referrals.map((r) => r.referrerId))])
      const currency = await getWhitelabelCurrency(tenant)
      const toSettle = new Map<string, { referrerId: number; ruleType: string }>()
      const weeks = completedIstWeeks(now, WEEKLY_LOSING_LOOKBACK_WEEKS)

      for (const [index, week] of weeks.entries()) {
        const weekRules = rules.filter((rule) => ruleCoversWeek(rule.createdAt, week))
        if (weekRules.length === 0) continue
        const lastChance = index === weeks.length - 1
        const periodFrom = week.from.toISOString()
        const [pl, open, paid] = await Promise.all([
          refereeWeekPlDb(tenant, refereeIds, week.from, week.to),
          lastChance ? Promise.resolve(new Map<number, { casino: boolean; sports: boolean }>()) : refereeOpenBetsDb(tenant, refereeIds, week.from, week.to),
          paidWeeklyLosingKeysDb(tenant, periodFrom),
        ])

        for (const referral of referrals) {
          const weekPl = pl.get(referral.refereeId)
          if (!weekPl) continue
          for (const rule of weekRules) {
            if (paid.has(`${rule.id}:${referral.refereeId}`)) continue
            const ruleType = rule.ruleType as LosingRuleType
            const lossBase = weeklyLossBase(ruleType, weekPl)
            const openBets = open.get(referral.refereeId)
            const decision = weekDecision({
              lossBase,
              openInRuleDomains: losingDomains(ruleType).some((domain) => openBets?.[domain] === true),
              lastChance,
            })
            if (decision === 'defer') stats.deferred++
            if (decision !== 'pay') continue
            const percent = rulePercent(rule)
            const amount = losingReward(lossBase, percent)
            if (amount <= 0) continue
            if (creditReferrers.has(referral.referrerId)) {
              stats.creditSkipped++
              continue
            }
            const earning = await insertWeeklyLosingEarningDb(tenant, {
              attributionId: referral.attributionId,
              ruleId: rule.id,
              ruleType,
              referrerId: referral.referrerId,
              refereeId: referral.refereeId,
              amount,
              currency,
              eventData: {
                eventType: 'weekly_losing',
                refereeId: referral.refereeId,
                periodFrom,
                periodTo: week.to.toISOString(),
                casinoPl: weekPl.casino,
                sportsPl: weekPl.sports,
                lossBase,
                percent,
              },
            })
            if (!earning) continue
            stats.paid++
            toSettle.set(`${referral.referrerId}:${ruleType}`, { referrerId: referral.referrerId, ruleType })
          }
        }
      }

      for (const { referrerId, ruleType } of toSettle.values()) {
        const result = await settlementService.settleEarnings(tenant, referrerId, ruleType)
        stats.errors += result.failed
      }
    } catch (error) {
      stats.errors++
      console.error(`[referral-weekly-losing] ${tenant}:`, error instanceof Error ? error.message : String(error))
    }
  }
  return stats
}
