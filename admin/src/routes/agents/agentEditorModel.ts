import { z } from 'zod'
import { usernameProblem } from '@/shared/utils/usernameRules'
import { allowedDomainsOn, type AdminModule } from '@/shared/core/adminModules'
import { modulesOffNow } from '@/shared/core/moduleAccessStore'

export interface AgentRate { domain: string; rate: number }
export interface AgentParentOption {
  id: string; username: string | null; levelIndex: number | null; schemeType: string
  allowedDomains?: string[]; sharingRates?: AgentRate[]; commissionRates?: AgentRate[]
  status?: string | null
}
export interface AgentRecord extends AgentParentOption {
  phone?: string | null; status: string; parentAgentId?: string | null; tallyEnabled?: boolean; tallyDomains?: string[] | null
  carryForwardLoss?: boolean | null
}
/**
 * The domains the editor offers out of those available (the parent's, the agent's own, or all three): never a product
 * switched off for the whitelabel (owner 2026-12-10).
 */
export function agentDomainChoices(available: readonly string[], off: readonly AdminModule[] = modulesOffNow()): string[] {
  return allowedDomainsOn(available, off)
}
/**
 * A domain list as picked on screen, with the off products the agent already has added back: a product switched off
 * is hidden, not taken away, so turning it on again restores it (owner 2026-12-10).
 */
export function keepHiddenDomains(picked: readonly string[], current: readonly string[], off: readonly AdminModule[] = modulesOffNow()): string[] {
  const shown = allowedDomainsOn(picked, off)
  const hidden = current.filter((domain) => off.includes(domain.toLowerCase() as AdminModule) && !shown.includes(domain))
  return [...shown, ...hidden]
}
/** SHARING and CREDIT hierarchies stop at level 4; COMMISSION has no depth cap. */
export const MAX_AGENT_LEVEL = 4
/**
 * Whether a COMMISSION agent's cross-domain tally is on: the flag AND at least one domain, which is how commission
 * is calculated (the server's tallyIsOn / applyTallyRulesForSettlement). Every screen shows the tally by this rule,
 * so a flag left on with no domain reads "off" everywhere, as it is paid.
 */
export function tallyIsOn(enabled: boolean | null | undefined, domains: readonly string[] | null | undefined): boolean {
  return Boolean(enabled) && (domains ?? []).length > 0
}
/** Agents that may be chosen as a new agent's parent: same scheme, ACTIVE, and (SHARING/CREDIT) below level 4. */
export function eligibleParentAgents<T extends AgentParentOption>(options: readonly T[], schemeType: string): T[] {
  return options.filter((option) => option.schemeType === schemeType && (option.status == null || option.status.toUpperCase() === 'ACTIVE') &&
    (schemeType === 'COMMISSION' || (option.levelIndex ?? 1) < MAX_AGENT_LEVEL))
}
/**
 * The most each allowed domain's rate may be, as the scheme panel worked it out, and whose limit that is: the
 * parent agent's own rate, or (a root SHARING/CREDIT agent a whitelabel admin creates) the whitelabel's sharing.
 * `owner` is null when nothing caps the rate below 100. It is only for the words: the form names the right one.
 */
export interface RateCaps { limits: Record<string, number | null>; blocked: boolean; missingWhitelabelDomains: string[]; owner: 'parent' | 'whitelabel' | null }
const capsSchema = z.object({ limits: z.record(z.string(), z.number().nullable()), blocked: z.boolean(), missingWhitelabelDomains: z.array(z.string()), owner: z.enum(['parent', 'whitelabel']).nullable() })
/**
 * What the agent form holds (owner, 2026-11-18). Creating asks for the username, the password, the scheme type,
 * the parent agent, the hierarchy level, the allowed domains and the scheme configuration (rates, a CREDIT
 * agent's chips, a COMMISSION agent's tally). The status is asked on the edit page only (a new agent is ACTIVE);
 * the currency is the whitelabel's base one, set by the form and never shown. There is no phone.
 */
const base = z.object({
  id: z.string(), username: z.string(), password: z.string(),
  schemeType: z.enum(['COMMISSION', 'SHARING', 'CREDIT']), allowedDomains: z.array(z.string()),
  status: z.string().min(1, 'Please select account status'), parentAgentId: z.string().nullable(), levelIndex: z.number().nullable(),
  tallyEnabled: z.boolean(), tallyDomains: z.array(z.string()), currency: z.string().min(1, 'Currency is required'),
  // COMMISSION only (owner 2026-12-14): on, last week's loss comes off this week's commission. Only an administrator sets it.
  carryForwardLoss: z.boolean(),
  commissionRates: z.record(z.string(), z.number().nullable()), sharingRates: z.record(z.string(), z.number().nullable()),
  // CREDIT only, at creation (spec 2026-11-02 §4.4; owner 2026-12-13: no credit reference). Chips deposited to the new agent from its parent (the whitelabel pool for a root agent). Blank or 0: none.
  // Offered only when the creator is that parent (givesOpeningChips).
  openingChips: z.number().min(0, 'Opening chips cannot be negative').nullable(),
  // The parent's free chips, read by the Scheme step; null while unknown (the server checks it then).
  _chipsFree: z.number().nullable(),
  _usernameError: z.string(), _parentLevel: z.number(), _caps: capsSchema,
})
export type AgentEditorValues = z.infer<typeof base>
export function agentEditorSchema(isEdit: boolean, off: readonly AdminModule[] = modulesOffNow()) {
  return base.superRefine((value, context) => {
    const issue = (path: (string | number)[], message: string) => context.addIssue({ code: 'custom', path, message })
    if (!isEdit) {
      if (!allowedDomainsOn(value.allowedDomains, off).length) issue(['allowedDomains'], 'Select at least one domain')
      // A new agent's username follows the rules every new account's does (shared/utils/usernameRules.ts): small
      // letters and digits only, no underscore. A name the server already holds is refused here as well.
      const username = usernameProblem(value.username)
      if (username) issue(['username'], username)
      else if (value._usernameError) issue(['username'], value._usernameError)
      // Checked as it is sent (createAgentInput trims it): "     a" is a one-character password.
      if (!value.password.trim()) issue(['password'], 'Please enter password')
      else if (value.password.trim().length < 6) issue(['password'], 'Password must be at least 6 characters')
    }
    // A tally switched on with nothing to tally would be paid as off (tallyIsOn), so the editor asks for a domain.
    if (value.schemeType === 'COMMISSION' && value.tallyEnabled && !value.tallyDomains.length) issue(['tallyDomains'], 'Select at least one domain to tally, or turn the tally off')
    // The level is chosen on Create only; the edit page does not show it, so it does not check it either (an issue
    // on a field that is not there blocked Update with nothing to see).
    if (!isEdit && value.schemeType !== 'COMMISSION' && value.levelIndex == null) issue(['levelIndex'], 'Hierarchy level is required')
    if (!isEdit && value.schemeType !== 'COMMISSION' && value.levelIndex != null && value._parentLevel > 0 && value.levelIndex <= value._parentLevel) issue(['levelIndex'], `Level must be greater than parent's level (L${value._parentLevel})`)
    // The opening deposit cannot take more than the parent's free chips (spec 2026-11-02 decision 4).
    if (!isEdit && value.schemeType === 'CREDIT' && value.openingChips != null && value._chipsFree != null && value.openingChips > value._chipsFree) {
      issue(['openingChips'], `Not enough chips: ${Math.max(0, value._chipsFree).toFixed(2)} free`)
    }
    const key = value.schemeType === 'COMMISSION' ? 'commissionRates' : 'sharingRates'
    // A product switched off for the whitelabel has no rate field on screen: its rate is not checked (nor sent).
    for (const domain of allowedDomainsOn(value.allowedDomains, off)) {
      const rate = value[key][domain]
      const cap = value._caps.limits[domain] ?? 100
      if (rate == null) issue([key, domain], `Please enter ${domain} ${value.schemeType === 'COMMISSION' ? 'commission' : 'sharing'} rate`)
      else if (!Number.isFinite(rate) || rate < 0 || rate > 100) issue([key, domain], 'Rate must be between 0 and 100')
      else if (value._caps.blocked) issue([key, domain], 'Waiting for parent rate limits')
      // Refused in words, with the number left as typed. The rate field does not clamp to the cap (SchemeConfig):
      // a share of money the admin typed is never changed for them.
      else if (rate > cap) issue([key, domain], `Rate cannot exceed ${value._caps.owner === 'whitelabel' ? "the whitelabel's sharing" : "parent's rate"} (${cap.toFixed(2)}%) for ${domain}`)
      else if (value._caps.missingWhitelabelDomains.includes(domain)) issue([key, domain], `Whitelabel has no sharing configured for ${domain}. Cannot assign.`)
    }
  })
}
export function agentEditorValues(record?: AgentRecord): AgentEditorValues {
  // Agent field resolvers already return percentage units (persisted decimal ×100).
  const rates = (source?: AgentRate[]) => Object.fromEntries((source || []).map(({ domain, rate }) => [domain, Number(Number(rate).toFixed(2))]))
  return { id: record?.id || '', username: record?.username || '', password: '',
    schemeType: (record?.schemeType || 'COMMISSION') as AgentEditorValues['schemeType'], allowedDomains: record?.allowedDomains || [], status: record?.status || 'ACTIVE',
    // A new agent starts with the cross-domain tally off (it only applies to COMMISSION): it used to start "on" with
    // no domain, which tallied nothing. An edit shows the stored tally as it is paid (tallyIsOn).
    parentAgentId: record?.parentAgentId || null, levelIndex: record?.levelIndex ?? null, tallyEnabled: record ? tallyIsOn(record.tallyEnabled, record.tallyDomains) : false,
    tallyDomains: record?.tallyDomains || [], carryForwardLoss: Boolean(record?.carryForwardLoss), currency: 'INR', commissionRates: rates(record?.commissionRates), sharingRates: rates(record?.sharingRates),
    openingChips: null, _chipsFree: null, _usernameError: '', _parentLevel: 0, _caps: { limits: {}, blocked: false, missingWhitelabelDomains: [], owner: null } }
}
/** A signed-in agent always creates under itself; anyone else (an admin) picks the parent, or none. */
function isAgentCreator(creator?: { schemeType: string } | null): boolean {
  return Boolean(creator && ['SHARING', 'CREDIT', 'COMMISSION'].includes(creator.schemeType))
}
/**
 * Whether the creator may give the new CREDIT agent opening chips. Only its direct parent moves its chips (spec
 * 2026-11-02 decision 3), at creation too: an agent creating its own sub-agent, or an admin creating a root agent
 * (from the whitelabel pool). An admin who picks a parent agent leaves them to that agent, which deposits once
 * the account exists; the server refuses opening chips from anyone else.
 */
export function givesOpeningChips(values: Pick<AgentEditorValues, 'schemeType' | 'parentAgentId'>, creator?: { schemeType: string } | null): boolean {
  return values.schemeType === 'CREDIT' && (isAgentCreator(creator) || !values.parentAgentId)
}
export function createAgentInput(values: AgentEditorValues, creator?: { id: string; schemeType: string; levelIndex: number | null }) {
  const isAgent = isAgentCreator(creator)
  const parentAgentId = isAgent && creator ? creator.id : values.parentAgentId || null
  const parentLevel = creator?.levelIndex || 1
  const levelIndex = isAgent && (!values.levelIndex || values.levelIndex <= parentLevel) ? parentLevel + 1 : values.levelIndex || null
  const commission = values.schemeType === 'COMMISSION'
  // No phone and no status choice at creation: the server stores no phone, and values.status is ACTIVE.
  return { username: values.username.trim().toLowerCase(), password: values.password.trim(),
    schemeType: values.schemeType, allowedDomains: values.allowedDomains, status: values.status.toUpperCase(), parentAgentId, levelIndex,
    // Tally is a COMMISSION setting; other schemes never send it on, and it is on only with a domain (tallyIsOn).
    tallyEnabled: commission && tallyIsOn(values.tallyEnabled, values.tallyDomains), tallyDomains: commission ? values.tallyDomains : [],
    // Carry Forward Loss: an administrator's choice for a COMMISSION agent; an agent creating a sub-agent never sends it
    // (the server refuses it on), so the sub-agent starts off.
    ...(isAgent ? {} : { carryForwardLoss: commission && values.carryForwardLoss }), currency: values.currency || 'INR',
    // Left out (none) unless the creator is the new agent's direct parent, whatever the form still holds.
    ...(givesOpeningChips(values, creator) && values.openingChips != null && Number.isFinite(values.openingChips) && values.openingChips > 0 ? { openingChips: values.openingChips } : {}) }
}
/**
 * The updateAgent input. An agent editing one of its sub-agents may change the domains (within the
 * parent's) and the status only: the hierarchy level, the parent, the tally and Carry Forward Loss stay
 * as they are, so they are not sent at all. Carry Forward Loss is sent for a COMMISSION agent only.
 */
export interface AgentUpdateInput {
  id: string; allowedDomains: string[]; status: string
  parentAgentId?: string | null; levelIndex?: number | null; tallyEnabled?: boolean; tallyDomains?: string[]; carryForwardLoss?: boolean
}
export function updateAgentInput(id: string, values: AgentEditorValues, options: { agentCaller?: boolean } = {}): AgentUpdateInput {
  if (options.agentCaller) return { id, allowedDomains: values.allowedDomains, status: values.status.toUpperCase() }
  return { id, allowedDomains: values.allowedDomains, status: values.status.toUpperCase(), parentAgentId: values.parentAgentId || null,
    levelIndex: values.levelIndex || null, tallyEnabled: tallyIsOn(values.tallyEnabled, values.tallyDomains), tallyDomains: values.tallyDomains,
    ...(values.schemeType === 'COMMISSION' ? { carryForwardLoss: values.carryForwardLoss } : {}) }
}
/** A setCommissionConfig input (commissionRate) or a setSharingConfig input (shareRate), as a fraction. */
export interface AgentRateInput { agentId: string; domain: string; effectiveFrom: string; commissionRate?: number; shareRate?: number }
/**
 * One rate input per allowed domain with a rate. 0 is a real rate (it can lower a rate to zero); blank is "not set".
 * Given the record being edited, only the rates that differ from its current ones (both in percent, to 2 decimals):
 * re-sending an unchanged rate added one more identical open row to the agent's rate history on every save.
 */
export function agentRateInputs(agentId: string, values: AgentEditorValues, effectiveFrom: string, current?: AgentRecord, off: readonly AdminModule[] = modulesOffNow()): AgentRateInput[] {
  const commission = values.schemeType === 'COMMISSION'
  const currentRates = current ? (commission ? current.commissionRates : current.sharingRates) ?? [] : []
  const percent = (rate: number) => Number(Number(rate).toFixed(2))
  const unchanged = (domain: string, rate: number) => currentRates.some((row) => row.domain === domain && percent(row.rate) === percent(rate))
  return Object.entries(commission ? values.commissionRates : values.sharingRates)
    .filter(([domain, rate]) => allowedDomainsOn(values.allowedDomains, off).includes(domain) && rate != null && Number.isFinite(Number(rate)) && Number(rate) >= 0)
    .filter(([domain, rate]) => !unchanged(domain, Number(rate)))
    .map(([domain, rate]) => commission ? { agentId, domain, commissionRate: Number(rate) / 100, effectiveFrom } : { agentId, domain, shareRate: Number(rate) / 100, effectiveFrom })
}
