import { useEffect, useRef, useState } from 'react'
import { useQuery, useLazyQuery, gql } from '@apollo/client'
import type { DocumentNode } from 'graphql'
import { DIAL_CODES } from '@/shared/config/phoneCodes'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { Card } from '@/ui/components/Card'
import { TextField } from '@/ui/components/TextField'
import { PasswordField } from '@/ui/components/PasswordField'
import { Select } from '@/ui/components/Select'
import { Combobox } from '@/ui/components/Combobox'
import { Notice } from '@/ui/components/Notice'
import { Button } from '@/ui/components/Button'
import { NumberField } from '@/ui/components/NumberField'
import type { FormApi } from '@/ui/form/useForm'
// The chips reads only, not the module's barrel: the form needs no chips component.
import { useChipAccount, useChipPool } from '@/modules/chips/chipHooks'
import { useUsernameBox } from '@/shared/hooks/useUsernameBox'
import { USERNAME_HELP } from '@/shared/utils/usernameRules'
import { playerTypeOptions, givesOpeningChips, isAgentPlayer, isCreditPlayer, needsPhone, phoneAvailabilityValue, type PlayerCreateValues } from '../playerCreateModel'
import styles from '../PlayerCreateForm.module.css'

const CREDIT_AGENTS_QUERY = gql`
  query CreditAgentsForPlayerCreate {
    agents {
      agentsPage(
        schemeType: CREDIT
        status: "ACTIVE"
        limit: 1000
        offset: 0
        includeStats: false
      ) {
        items {
          id
          username
          parentAgentId
          levelIndex
          schemeType
          status
        }
      }
    }
  }
`;

const SHARING_AGENTS_QUERY = gql`
  query SharingAgentsForPlayerCreate {
    agents {
      agentsPage(
        schemeType: SHARING
        status: "ACTIVE"
        limit: 1000
        offset: 0
        includeStats: false
      ) {
        items {
          id
          username
          parentAgentId
          levelIndex
          schemeType
          status
        }
      }
    }
  }
`;

const COMMISSION_AGENTS_QUERY = gql`
  query CommissionAgentsForPlayerCreate {
    agents {
      agentsPage(
        schemeType: COMMISSION
        status: "ACTIVE"
        limit: 1000
        offset: 0
        includeStats: false
      ) {
        items {
          id
          username
          parentAgentId
          levelIndex
          schemeType
          status
        }
      }
    }
  }
`;

const CHECK_PHONE_AVAILABLE_QUERY = gql`
  query CheckPhoneAvailable($phone: String!, $excludeUserId: Int) {
    checkPhoneAvailable(phone: $phone, excludeUserId: $excludeUserId) {
      available
      message
    }
  }
`;
const CHECK_USERNAME_AVAILABLE_QUERY = gql`
  query CheckUsernameAvailable($username: String!) {
    checkUsernameAvailable(username: $username) {
      available
      message
    }
  }
`;

const VIP_TIERS_QUERY = gql`
  query VipTiersForPlayerCreate {
    vipTiers {
      id
      name
      status
    }
  }
`;
/** An agent to own the player. */
interface AgentOption { id: string; username: string | null; parentAgentId?: string | null; levelIndex?: number | null; schemeType?: string | null; status?: string | null }
interface AgentsData { agents: { agentsPage: { items: AgentOption[] } } }
const agentDescription = (agent: AgentOption) => [`L${agent.levelIndex ?? 1}`, agent.schemeType ? agent.schemeType[0] + agent.schemeType.slice(1).toLowerCase() : null].filter(Boolean).join(' · ')
/**
 * Every field the create form asks for, in one card (owner, 2026-11-18): the player type and what that type needs
 * (its agent; a credit player's credit reference and opening chips), full name, username, phone, password and, for
 * an admin, the VIP tier. An agent's form has no type or agent to pick: both follow the agent. A CREDIT agent's
 * player is asked for no phone (needsPhone): it signs in to the player site with its username.
 */
export default function BasicInfo({ form, agentMode = false, phoneQuery }: {
  form: FormApi<PlayerCreateValues>; agentMode?: boolean; phoneQuery?: DocumentNode
}) {
  const { playerType, phone, dialCode } = form.values
  // Agents switched off for the whitelabel: no agent player types (owner 2026-12-10).
  const typeOptions = playerTypeOptions(useModulesOff())
  const { setValue, getValue } = form
  const previousType = useRef(playerType)
  useEffect(() => {
    // Another type has another owner, and its opening chips another source (the pool or an agent): both start over.
    if (previousType.current !== playerType) { setValue('agentId', ''); setValue('openingChips', null) }
    previousType.current = playerType
  }, [playerType, setValue])
  const credit = useQuery<AgentsData>(CREDIT_AGENTS_QUERY, { skip: agentMode || playerType !== 'AGENT_CREDIT' })
  const sharing = useQuery<AgentsData>(SHARING_AGENTS_QUERY, { skip: agentMode || playerType !== 'SHARING_AGENT_PLAYER' })
  const commission = useQuery<AgentsData>(COMMISSION_AGENTS_QUERY, { skip: agentMode || playerType !== 'COMMISSION_AGENT_PLAYER' })
  const selected = playerType === 'AGENT_CREDIT' ? credit : playerType === 'SHARING_AGENT_PLAYER' ? sharing : commission
  // Every ACTIVE agent of the scheme at any level, sub-agents included (the server filters on status; a stale row is kept out here too).
  const agents = (selected.data?.agents.agentsPage.items || []).filter((agent) => !agent.status || agent.status.toUpperCase() === 'ACTIVE')
  // A credit player's opening chips come from its direct parent only (spec 2026-11-02 §4.4, decision 3): the
  // whitelabel pool for a whitelabel credit player; for an agent credit player, its chosen CREDIT agent's own free
  // chips, the admin acting for that agent (owner decision 2026-11-04); a CREDIT agent's own chips for its own
  // player. The Credit Reference and Opening Chips show once that parent is known (givesOpeningChips).
  const agentId = form.values.agentId
  const opensWithChips = givesOpeningChips({ playerType, targetAgentId: form.values.targetAgentId, agentId }, agentMode)
  const fromAgent = !agentMode && opensWithChips && playerType === 'AGENT_CREDIT'
  const pool = useChipPool({ skip: agentMode || !opensWithChips || fromAgent })
  const parent = useChipAccount('AGENT', agentId, { skip: !fromAgent })
  // The chosen agent's figures only: never the agent chosen before it while the new read is on its way.
  const parentAccount = fromAgent && parent.account && parent.account.id.toLowerCase() === agentId.toLowerCase() ? parent.account : null
  const chipsFree = agentMode ? undefined : opensWithChips ? (fromAgent ? parentAccount?.available : pool.pool?.available) ?? null : null
  const parentName = agents.find((agent) => agent.id === agentId)?.username || parentAccount?.username || 'the agent'
  useEffect(() => {
    // Agent mode reads the agent's own chips in the form itself.
    if (chipsFree !== undefined && getValue('_chipsFree') !== chipsFree) setValue('_chipsFree', chipsFree)
  }, [chipsFree, getValue, setValue])
  const knownFree = agentMode ? form.values._chipsFree : chipsFree
  const free = knownFree != null ? ` (${Math.max(0, knownFree).toFixed(2)} free)` : ''
  const chipsSource = agentMode ? 'your chips' : fromAgent ? `${parentName}'s chips` : 'the whitelabel pool'

  const phoneNeeded = needsPhone(playerType)
  const [checking, setChecking] = useState(false)
  const [checkPhone] = useLazyQuery<{ checkPhoneAvailable: { available: boolean; message?: string } }>(phoneQuery || CHECK_PHONE_AVAILABLE_QUERY, { fetchPolicy: 'network-only', errorPolicy: 'all' })
  useEffect(() => {
    let active = true
    setChecking(false); setValue('_phoneError', '')
    // No phone field, nothing to look up (a number typed before the type changed stays out of it).
    if (!phoneNeeded) return
    const normalized = phoneAvailabilityValue(phone, agentMode ? undefined : dialCode)
    if (!normalized || normalized.length < 6) return
    const timer = setTimeout(() => {
      setChecking(true)
      void checkPhone({ variables: { phone: normalized, excludeUserId: undefined } }).then((result) => {
        if (!active) return
        const availability = result.data?.checkPhoneAvailable
        setValue('_phoneError', availability && !availability.available ? availability.message || 'This phone number is already registered' : '')
      }).catch(() => { if (active) setValue('_phoneError', '') }).finally(() => { if (active) setChecking(false) })
    }, 500)
    return () => { active = false; clearTimeout(timer) }
  }, [phone, dialCode, agentMode, phoneNeeded, setValue, checkPhone])

  // The username box (useUsernameBox; owner, 2026-11-18): only small letters and digits get in, and the name is
  // looked up when the box is left. The lookup is a courtesy, so one that cannot be made (no connection, a server
  // that does not have the query yet) raises no toast: skipNotification keeps the API client's error link quiet.
  const [checkUsername] = useLazyQuery<{ checkUsernameAvailable: { available: boolean; message?: string | null } }>(CHECK_USERNAME_AVAILABLE_QUERY, { fetchPolicy: 'network-only', errorPolicy: 'all' })
  const usernameField = form.field('username')
  const usernameBox = useUsernameBox({
    field: usernameField, getUsername: () => getValue('username'),
    getLookupError: () => getValue('_usernameError'), setLookupError: (message) => setValue('_usernameError', message),
    lookup: async (username) => (await checkUsername({ variables: { username }, context: { skipNotification: true } })).data?.checkUsernameAvailable,
  })

  // Picking a tier pins it, which the server allows only with VIP update rights. A credit player has no tier.
  const permissions = useAuthStore((state) => state.permissions)
  const canSetVip = !agentMode && hasPermissionWithNested(permissions, 'players.vip', 'update')
  const vip = useQuery<{ vipTiers: { id: string; name: string; status: string }[] }>(VIP_TIERS_QUERY, { skip: !canSetVip })
  const vipOptions = (vip.data?.vipTiers || []).filter((tier) => tier.status === 'active')
  const creditPlayer = isCreditPlayer(playerType)
  const showVip = canSetVip && !creditPlayer
  useEffect(() => {
    if (creditPlayer && getValue('vipTier')) setValue('vipTier', '')
  }, [creditPlayer, getValue, setValue])

  return <Card title="Player Details"><div className={styles.stack}>
    {!agentMode && <Select label="Player Type" {...form.field('playerType')} options={typeOptions} layout="stacked" required />}
    {!agentMode && isAgentPlayer(playerType) && <Combobox label={playerType === 'AGENT_CREDIT' ? 'Credit Agent' : playerType === 'SHARING_AGENT_PLAYER' ? 'Sharing Agent' : 'Commission Agent'}
      {...form.field('agentId')} value={form.values.agentId || null} onChange={(value) => setValue('agentId', value || '')} required loading={selected.loading}
      options={agents.map((agent) => ({ value: agent.id, label: agent.username || agent.id, description: agentDescription(agent) }))}
      help={playerType === 'AGENT_CREDIT' ? "Active agents at every level of the hierarchy. The player's opening chips come from this agent's chips." : 'Active agents at every level of the hierarchy.'} />}
    {!agentMode && isAgentPlayer(playerType) && selected.error && <Notice tone="error" title="Unable to load agents" action={<Button size="sm" onClick={() => void selected.refetch()}>Retry</Button>}>{selected.error.message}</Notice>}
    {opensWithChips && <div className={styles.fields}>
      <NumberField label="Credit Reference" {...form.field('creditLimit')} value={form.values.creditLimit ?? null} min={0} precision={2}
        help="Optional. A reference only: it moves no chips. The player's Ref P/L is its chips less this. Leave blank for 0." />
      <NumberField label="Opening Chips" {...form.field('openingChips')} value={form.values.openingChips ?? null} min={0} precision={2}
        help={`Optional. Deposited from ${chipsSource}${free}.`} />
    </div>}
    <div className={styles.fields}>
      <TextField label="Full Name" {...form.field('name')} required placeholder="e.g., John Smith" />
      <TextField label="Username" {...usernameField} {...usernameBox.inputProps} required placeholder="e.g., rahul99"
        error={form.errors.username || form.values._usernameError || undefined}
        help={usernameBox.checking ? 'Checking username…' : `${USERNAME_HELP}${phoneNeeded ? '' : ' The player signs in with this username.'}`} />
      {phoneNeeded && <div className={agentMode ? undefined : styles.phone}>
        {!agentMode && <Combobox label="Dial Code" {...form.field('dialCode')} options={DIAL_CODES.map((option) => ({ value: option.code, label: option.label }))}
          value={form.values.dialCode || null} onChange={(value) => setValue('dialCode', value || '')} />}
        <TextField label={agentMode ? 'Phone' : 'Phone Number'} {...form.field('phone')} required inputMode="numeric" maxLength={agentMode ? 10 : undefined}
          onChange={(value) => setValue('phone', value.replace(/[^0-9]/g, ''))} error={form.errors.phone || form.values._phoneError || undefined}
          help={checking ? 'Checking phone availability…' : agentMode ? 'Enter a 10-digit phone number' : 'Enter digits only (without country code or spaces)'} />
      </div>}
      <PasswordField label="Password" {...form.field('password')} autoComplete="new-password" required help="At least 8 characters" />
      {showVip && <Combobox label="VIP Tier" {...form.field('vipTier')} value={form.values.vipTier || null} loading={vip.loading} clearable placeholder="Automatic"
        onChange={(value) => setValue('vipTier', value || '')} options={vipOptions.map((tier) => ({ value: tier.id, label: tier.name }))}
        help="Optional. Left empty, the tier follows the player's monthly deposits." />}
    </div>
    {showVip && vip.error && <Notice tone="error" title="VIP tiers unavailable">{vip.error.message}</Notice>}
  </div></Card>
}
