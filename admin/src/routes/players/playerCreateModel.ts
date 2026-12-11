import { z } from 'zod'
import { getDefaultDialCodeForWhitelabel } from '@/shared/config/phoneCodes'
import { usernameProblem } from '@/shared/utils/usernameRules'
import type { AdminModule } from '@/shared/core/adminModules'
import { modulesOffNow } from '@/shared/core/moduleAccessStore'
// A player's username follows the rules every new account's does (shared/utils/usernameRules.ts; owner,
// 2026-11-18): small letters and digits only, no spaces, 3 to 50 characters, unique in the whitelabel.
export { USERNAME_MAX, USERNAME_MIN, cleanUsername, usernameProblem } from '@/shared/utils/usernameRules'
export const PLAYER_TYPES = [
  { value: 'REGULAR', label: 'Regular Player' }, { value: 'AGENT_CREDIT', label: 'Agent Credit Player' },
  { value: 'WHITELABEL_CREDIT', label: 'Whitelabel Credit Player' }, { value: 'SHARING_AGENT_PLAYER', label: 'Sharing Agent Player' },
  { value: 'COMMISSION_AGENT_PLAYER', label: 'Commission Agent Player' },
]
/** The player types an admin may pick: no agent player type while agents are switched off (owner 2026-12-10). */
export function playerTypeOptions(off: readonly AdminModule[] = modulesOffNow()) {
  return off.includes('agents') ? PLAYER_TYPES.filter((type) => !isAgentPlayer(type.value)) : PLAYER_TYPES
}
/**
 * Every player needs a phone except a CREDIT agent's (AGENT_CREDIT; owner, 2026-11-18): that player is given a
 * username and a password and signs in to the player site with the username, so its form asks for no phone. The
 * server applies the same rule (admin-backend domains/users/playerPhone.ts).
 */
export function needsPhone(playerType: string): boolean { return playerType !== 'AGENT_CREDIT' }
const amount = z.number().min(0, 'Must be zero or greater').nullable().optional()
/**
 * What the create form asks for (owner, 2026-11-18): the player type and what that type needs (its agent; a credit
 * player's credit reference and opening chips), full name, username, phone (not for a CREDIT agent's player:
 * needsPhone), password and, for an admin, the VIP tier. Nothing else: the betting controls are the upline's, and the status, currency and bonus eligibility are the
 * server's defaults. All of them can be changed on the player afterwards.
 */
const base = z.object({
  name: z.string(), username: z.string(), password: z.string(), phone: z.string(), dialCode: z.string(),
  playerType: z.string(), agentId: z.string(), targetAgentId: z.string(),
  // Admin only, and never a credit player. Blank: the tier follows the player's deposits (Automatic).
  vipTier: z.string(),
  // What the availability checks answered: the phone's as it is typed, the username's when its box is left.
  _phoneError: z.string(), _usernameError: z.string(),
  // Credit players only (AGENT_CREDIT / WHITELABEL_CREDIT, spec 2026-11-02 §4.4). creditLimit is the input's name
  // for the credit reference: a reference only, which moves no chips. Blank is sent as 0: it can be set later.
  creditLimit: amount,
  // Chips deposited to the new player from its parent. Blank or 0: none. Offered only when the creator may give them
  // (givesOpeningChips).
  openingChips: amount,
  // The parent's free chips, read by the form; null while unknown (the server checks it then).
  _chipsFree: z.number().nullable(),
})
export type PlayerCreateValues = z.infer<typeof base>
export function isCreditPlayer(type: string) { return type === 'AGENT_CREDIT' || type === 'WHITELABEL_CREDIT' }
export function isAgentPlayer(type: string) { return ['AGENT_CREDIT', 'SHARING_AGENT_PLAYER', 'COMMISSION_AGENT_PLAYER'].includes(type) }
export function playerTypeForScheme(scheme: string) {
  return scheme === 'CREDIT' ? 'AGENT_CREDIT' : scheme === 'SHARING' ? 'SHARING_AGENT_PLAYER' : scheme === 'COMMISSION' ? 'COMMISSION_AGENT_PLAYER' : 'REGULAR'
}
/**
 * Whether the creator may give the new credit player opening chips. They come only from its direct parent (spec
 * 2026-11-02 decision 3), at creation too: a CREDIT agent gives them to its own AGENT_CREDIT player; an admin gives a
 * WHITELABEL_CREDIT player chips from the whitelabel pool and, once its CREDIT agent is chosen, an AGENT_CREDIT player
 * chips from that agent's own free chips (owner decision 2026-11-04). This also decides when the Credit Reference
 * and Opening Chips fields show. A player an agent creates for a sub-agent gets its chips from that sub-agent after
 * the account exists; the server refuses them from anyone else.
 */
export function givesOpeningChips(value: Pick<PlayerCreateValues, 'playerType' | 'targetAgentId' | 'agentId'>, agentMode: boolean): boolean {
  if (agentMode) return value.playerType === 'AGENT_CREDIT' && value.targetAgentId === 'self'
  return value.playerType === 'WHITELABEL_CREDIT' || (value.playerType === 'AGENT_CREDIT' && Boolean(value.agentId))
}
export function playerCreateSchema(agentMode: boolean) {
  return base.superRefine((value, context) => {
    const issue = (path: keyof PlayerCreateValues, message: string) => context.addIssue({ code: 'custom', path: [path], message })
    if (!value.name.trim()) issue('name', agentMode ? 'Full name is required' : 'Please enter full name')
    else if (!agentMode && value.name.length < 2) issue('name', 'Name must be at least 2 characters')
    // Required in both forms, with one set of rules. A name the server already holds is refused here as well.
    const username = usernameProblem(value.username)
    if (username) issue('username', username)
    else if (value._usernameError) issue('username', value._usernameError)
    // A CREDIT agent's player has no phone field: whatever the hidden field still holds is neither checked nor sent.
    if (needsPhone(value.playerType)) {
      if (!value.phone) issue('phone', agentMode ? 'Phone number is required' : 'Please enter phone number')
      else if (!new RegExp(agentMode ? '^[0-9]{10}$' : '^[0-9]{6,15}$').test(value.phone)) issue('phone', agentMode ? 'Please enter a valid 10-digit phone number' : 'Please enter a valid phone number')
      else if (value._phoneError) issue('phone', value._phoneError)
    }
    // Every player needs a password of at least 8 characters, surrounding spaces not counted: the server refuses
    // anything else.
    const password = value.password.trim()
    if (!password) issue('password', 'Password is required')
    else if (password.length < 8) issue('password', 'Password must be at least 8 characters')
    if (!agentMode && isAgentPlayer(value.playerType) && !value.agentId) issue('agentId', 'Please select an agent')
    // The opening deposit cannot take more than the parent's free chips (spec 2026-11-02 decision 4), when the
    // creator gives them at all (givesOpeningChips).
    if (givesOpeningChips(value, agentMode) && value.openingChips != null && value._chipsFree != null && value.openingChips > value._chipsFree) {
      issue('openingChips', `Not enough chips: ${Math.max(0, value._chipsFree).toFixed(2)} free`)
    }
  })
}

/** Opening chips go on the input only when there are some (spec 2026-11-02 §4.4: openingChips > 0). */
function openingChipsInput(value: PlayerCreateValues): { openingChips?: number } {
  const chips = value.openingChips
  return chips != null && Number.isFinite(chips) && chips > 0 ? { openingChips: chips } : {}
}
export function playerCreateValues(tenant?: string | null, scheme?: string): PlayerCreateValues {
  const agentMode = scheme !== undefined
  return { name: '', username: '', password: '', phone: '', dialCode: getDefaultDialCodeForWhitelabel(tenant),
    playerType: agentMode ? playerTypeForScheme(scheme) : 'REGULAR', agentId: '', targetAgentId: 'self', vipTier: '',
    _phoneError: '', _usernameError: '', creditLimit: null, openingChips: null, _chipsFree: null }
}
export function phoneAvailabilityValue(phone: string, dialCode?: string) {
  const digits = phone.replace(/\D/g, '')
  if (!digits) return ''
  if (dialCode && !digits.startsWith(dialCode)) return `+${dialCode}${digits}`
  return digits.length >= 6 ? digits : ''
}
/**
 * createPlayer input: only what the form asks for. The API settles the rest: the betting controls from the
 * player's upline (its agent's domains, or the games the whitelabel has switched on), ACTIVE, the whitelabel's
 * base currency, bonus eligibility by player type, no stake or bet limits.
 */
export function adminPlayerInput(value: PlayerCreateValues) {
  const credit = isCreditPlayer(value.playerType)
  const digits = value.phone.replace(/\D/g, '')
  return { name: value.name.trim(), username: value.username,
    // No phone for a CREDIT agent's player (needsPhone): it signs in with its username.
    phone: needsPhone(value.playerType) ? value.dialCode ? `+${value.dialCode}${digits}` : digits : undefined,
    password: value.password.trim(), playerType: value.playerType || 'REGULAR',
    agentId: isAgentPlayer(value.playerType) ? value.agentId : undefined, creditLimit: credit ? value.creditLimit ?? 0 : undefined,
    vipTierId: credit ? undefined : value.vipTier || undefined,
    // From the whitelabel pool for a whitelabel credit player, from the chosen agent's chips for an agent credit player.
    ...(givesOpeningChips(value, false) ? openingChipsInput(value) : {}) }
}
/**
 * createPlayerForAgent input. No playerType: the API derives it (and the betting controls, currency and bonus
 * eligibility) from the owning agent, and ignores a type sent by an agent. The owner is the agent itself or one of
 * its ACTIVE sub-agents. A CREDIT agent's own player gets the credit reference and opening chips it was given; a
 * sub-agent's player starts at zero, because only its direct parent (the sub-agent) moves its chips (spec
 * 2026-11-02 decision 3, givesOpeningChips).
 */
export function agentPlayerInput(value: PlayerCreateValues, creator: { id: string; schemeType: string }) {
  const credit = creator.schemeType === 'CREDIT'
  const own = value.targetAgentId === 'self'
  return { username: value.username, password: value.password, name: value.name.trim(),
    // No phone for a CREDIT agent's player (needsPhone): it signs in with its username.
    phone: needsPhone(playerTypeForScheme(creator.schemeType)) ? value.phone : undefined,
    agentId: own ? creator.id : value.targetAgentId,
    creditLimit: credit ? own ? value.creditLimit ?? 0 : 0 : undefined,
    ...(credit && own ? openingChipsInput(value) : {}) }
}
