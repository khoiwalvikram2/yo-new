/**
 * The whitelabel switches for the player features that had no server check (owner 2026-12-10: a module that is
 * off must not work anywhere). Sports, casino, matka and registration were already refused server-side; this adds
 * bonuses, referrals and agent links. A missing switch is on, as in the database default.
 *
 * Money a player already holds is not trapped: forfeiting a bonus and moving an existing referral balance to cash
 * keep working.
 */
import { eq } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { appConfigs } from '@shared/db/schema.js'

export type PlayerModule = 'referrals' | 'bonuses' | 'agents'
export type PlayerModuleSwitches = Record<PlayerModule, boolean>

export const PLAYER_MODULE_OFF_MESSAGE: Record<PlayerModule, string> = {
  referrals: 'Referrals are not available on this site.',
  bonuses: 'Bonuses are not available on this site.',
  agents: 'Agent links are not available on this site.',
}

type SwitchRow = { referralsEnabled?: boolean | null; bonusesEnabled?: boolean | null; agentsEnabled?: boolean | null }

export function playerModuleSwitchesFrom(row: SwitchRow | null | undefined): PlayerModuleSwitches {
  return {
    referrals: row?.referralsEnabled !== false,
    bonuses: row?.bonusesEnabled !== false,
    agents: row?.agentsEnabled !== false,
  }
}

/** The whitelabel's switches, read fresh (one small row; a change must take effect at once). */
export async function readPlayerModuleSwitches(tenant: string): Promise<PlayerModuleSwitches> {
  const row = await db.query.appConfigs.findFirst({
    where: eq(appConfigs.whitelabelId, tenant),
    columns: { referralsEnabled: true, bonusesEnabled: true, agentsEnabled: true },
  })
  return playerModuleSwitchesFrom(row)
}

/** The refusal to answer with when the module is off, or null. */
export function moduleOffMeta(module: PlayerModule, switches: PlayerModuleSwitches): { code: 403; message: string } | null {
  return switches[module] ? null : { code: 403, message: PLAYER_MODULE_OFF_MESSAGE[module] }
}

/** Reads the switches and returns the refusal for this module, or null. */
export async function playerModuleOff(tenant: string, module: PlayerModule): Promise<{ code: 403; message: string } | null> {
  return moduleOffMeta(module, await readPlayerModuleSwitches(tenant))
}

/**
 * A signup's referral under the switches: an agent link signs up a plain player while agents are off, and a
 * player's referral code is ignored while referrals are off. The signup itself goes ahead.
 */
export function signupReferralUnderSwitches<R extends { kind: string }>(referral: R, switches: PlayerModuleSwitches): R | { kind: 'none' } {
  if (referral.kind === 'agent' && !switches.agents) return { kind: 'none' }
  if (referral.kind === 'user' && !switches.referrals) return { kind: 'none' }
  return referral
}
