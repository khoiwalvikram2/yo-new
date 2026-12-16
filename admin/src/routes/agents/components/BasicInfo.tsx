import { useEffect, useMemo } from 'react'
import { gql, useQuery, useLazyQuery } from '@apollo/client'
import { useAuthStore } from '@/shared/core/authStore'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { allowedDomainsOn, productsOn } from '@/shared/core/adminModules'
import { useCurrentWhitelabel } from '@/shared/core/useWhitelabels'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { APP_CONFIG } from '@/lib/graphql/appConfig'
import { Card } from '@/ui/components/Card'
import { TextField } from '@/ui/components/TextField'
import { PasswordField } from '@/ui/components/PasswordField'
import { Select } from '@/ui/components/Select'
import { RadioGroup } from '@/ui/components/RadioGroup'
import { CheckboxGroup } from '@/ui/components/CheckboxGroup'
import { Combobox } from '@/ui/components/Combobox'
import { Notice } from '@/ui/components/Notice'
import type { FormApi } from '@/ui/form/useForm'
import { useUsernameBox } from '@/shared/hooks/useUsernameBox'
import { USERNAME_HELP } from '@/shared/utils/usernameRules'
import { agentDomainChoices, eligibleParentAgents, keepHiddenDomains, type AgentEditorValues, type AgentParentOption } from '../agentEditorModel'
import { PARENT_AGENT_QUERY } from './agentEditorQueries'
import styles from '../AgentEditor.module.css'

const CHECK_AGENT_USERNAME_AVAILABLE_QUERY = gql`
  query CheckAgentUsernameAvailable($username: String!, $excludeAgentId: String) {
    agents {
      checkAgentUsernameAvailable(username: $username, excludeAgentId: $excludeAgentId) {
        available
        message
      }
    }
  }
`;

// The admin's parent picker: every ACTIVE agent of the scheme, at any level (not only the roots).
const AgentsQuery = gql`
  query GetSharingAgentsForBasicInfo($schemeType: AgentScheme, $status: String) {
    agents {
      agentsPage(schemeType: $schemeType, status: $status, limit: 500, includeStats: false) {
        items {
          id
          username
          levelIndex
          schemeType
          status
          allowedDomains
          sharingRates { domain rate }
        }
      }
    }
  }
`;

const SubAgentsQuery = gql`
  query GetSubAgentsForBasicInfo($parentAgentId: ID!) {
    agents {
      agentsPage(parentAgentId: $parentAgentId, limit: 100) {
        items {
          id
          username
          levelIndex
          schemeType
          allowedDomains
          sharingRates { domain rate }
        }
      }
    }
  }
`;

const LoggedInAgentQuery = gql`
  query GetLoggedInAgentForBasicInfo($id: ID!) {
    agents {
      agentProfile(id: $id) {
        id
        username
        levelIndex
        schemeType
        allowedDomains
        sharingRates { domain rate }
      }
    }
  }
`;
interface ParentData { agents: { agentsPage?: { items: AgentParentOption[] }; agentProfile?: AgentParentOption } }
export default function BasicInfo({ form, isEdit = false }: { form: FormApi<AgentEditorValues>; isEdit?: boolean }) {
  const agent = useAuthStore((state) => state.agent)
  const roles = useAuthStore((state) => state.roles)
  const { whitelabel } = useCurrentWhitelabel()
  const { getWhitelabelBaseCurrencyCode } = useCurrency()
  const isWhitelabelAdmin = roles.some((role) => role.toLowerCase().includes('whitelabel') || role.toLowerCase().includes('tenant'))
  const isAgent = Boolean(agent && ['SHARING', 'CREDIT', 'COMMISSION'].includes(agent.schemeType))
  const { schemeType, parentAgentId } = form.values
  const { setValue, setValues, getValue } = form
  // Only an admin creating an agent picks a parent; agents always create under themselves.
  const pickParent = !isAgent && !isEdit
  const { data: agentsData, loading: agentsLoading, error: agentsError } = useQuery<ParentData>(AgentsQuery, {
    variables: { schemeType: schemeType || 'COMMISSION', status: 'ACTIVE' }, skip: !schemeType || !pickParent, errorPolicy: 'all',
  })
  // The chosen (or existing) parent read by id, so its domains and level apply even when it is not in the picker's list.
  const { data: parentData } = useQuery<ParentData>(PARENT_AGENT_QUERY, { variables: { id: parentAgentId }, skip: !parentAgentId, errorPolicy: 'all' })
  const { data: subAgentsData } = useQuery<ParentData>(SubAgentsQuery, {
    variables: { parentAgentId: agent?.id ?? '' }, skip: !agent?.id || (schemeType !== 'COMMISSION' && agent.schemeType !== 'SHARING' && agent.schemeType !== 'CREDIT'),
  })
  const { data: loggedInAgentData } = useQuery<ParentData>(LoggedInAgentQuery, {
    variables: { id: agent?.id }, skip: !agent?.id || (schemeType !== 'COMMISSION' && agent.schemeType !== 'SHARING' && agent.schemeType !== 'CREDIT'),
  })
  const sharingAgents = useMemo(() => {
    let options = (agentsData?.agents.agentsPage?.items || []).filter((option) => option.schemeType === schemeType)
    if (isAgent && agent) {
      const profile = loggedInAgentData?.agents.agentProfile
      const children = (subAgentsData?.agents.agentsPage?.items || []).filter((option) => option.schemeType === schemeType)
      options = profile?.schemeType === schemeType ? [profile, ...children] : agent.schemeType === schemeType ?
        [{ id: agent.id, username: agent.username || agent.id, levelIndex: agent.levelIndex, schemeType: agent.schemeType, allowedDomains: agent.allowedDomains }, ...children] : children
    }
    return options
  }, [agentsData, subAgentsData, loggedInAgentData, isAgent, agent, schemeType])
  const fetchedParent = parentData?.agents.agentProfile
  const selectedParent = fetchedParent && fetchedParent.id === parentAgentId ? fetchedParent : sharingAgents.find((option) => option.id === parentAgentId)
  const parentLevel = selectedParent?.levelIndex ?? 0
  const parentOptions = useMemo(() => eligibleParentAgents(sharingAgents, schemeType).map((option) => ({
    value: option.id, label: option.username || option.id,
    description: `L${option.levelIndex ?? 1} · ${option.schemeType[0]}${option.schemeType.slice(1).toLowerCase()}`,
  })), [sharingAgents, schemeType])
  function chooseParent(id: string | null) {
    const parent = id ? sharingAgents.find((option) => option.id === id) : undefined
    // Under a parent agent the opening chips are that agent's to deposit (givesOpeningChips): an amount typed
    // for a root agent is dropped rather than kept out of sight.
    setValues({ parentAgentId: id || null, levelIndex: parent ? (parent.levelIndex ?? 1) + 1 : 1, ...(id ? { openingChips: null } : {}) })
  }
  function chooseScheme(value: AgentEditorValues['schemeType']) {
    // A parent must share the scheme, so a scheme change starts again from a top-level agent. The tally starts off:
    // switching it on here, with no domain chosen, tallied nothing while every screen showed "Tally".
    setValues({ schemeType: value, parentAgentId: null, levelIndex: 1, tallyEnabled: false, tallyDomains: [] })
  }
  const availableDomains = useMemo(() => selectedParent ? selectedParent.allowedDomains || [] :
    isAgent && agent ? agent.allowedDomains : ['sports', 'casino', 'matka'], [selectedParent, isAgent, agent])
  // A product switched off for the whitelabel is not offered; one the agent already has stays in its list, unseen,
  // so the save sends it back unchanged and turning the module on again restores it (owner 2026-12-10).
  const modulesOff = useModulesOff()
  const shownDomains = useMemo(() => agentDomainChoices(availableDomains, modulesOff), [availableDomains, modulesOff])
  const domainsField = form.field('allowedDomains')
  const { data: appConfigData } = useQuery<{ appConfig: { baseCurrency?: string } }>(APP_CONFIG, { errorPolicy: 'all', skip: !isWhitelabelAdmin })
  const baseCurrency = isWhitelabelAdmin ? appConfigData?.appConfig.baseCurrency || 'INR' : whitelabel?.id ? getWhitelabelBaseCurrencyCode() : 'INR'
  useEffect(() => {
    if (isEdit) return
    if (agent && isAgent) {
      const lockedScheme = agent.schemeType as AgentEditorValues['schemeType']
      if (lockedScheme !== getValue('schemeType')) setValue('schemeType', lockedScheme)
      if (getValue('parentAgentId') !== agent.id) setValue('parentAgentId', agent.id)
      const level = getValue('levelIndex')
      if (!level || level <= (agent.levelIndex || 1)) setValue('levelIndex', (agent.levelIndex || 1) + 1)
    } else if (getValue('parentAgentId') == null && getValue('levelIndex') == null) {
      // An admin's new agent starts at the top (L1). A chosen parent is kept when the step is revisited.
      setValue('levelIndex', 1)
    }
  }, [isEdit, isAgent, agent, setValue, getValue])
  useEffect(() => {
    if (!isEdit && getValue('currency') !== baseCurrency) setValue('currency', baseCurrency)
  }, [isEdit, baseCurrency, setValue, getValue])
  useEffect(() => {
    if (getValue('_parentLevel') !== parentLevel) setValue('_parentLevel', parentLevel)
    const current = getValue('allowedDomains')
    // A hidden (switched-off) product is left as it is: the editor never takes it away.
    const valid = current.filter((domain) => availableDomains.includes(domain) || !allowedDomainsOn([domain], modulesOff).length)
    if (valid.length !== current.length) setValue('allowedDomains', valid)
  }, [parentLevel, availableDomains, modulesOff, getValue, setValue])
  // The username box (useUsernameBox; owner, 2026-11-18): as a player's. Only small letters and digits get in,
  // and the name is looked up when the box is left. The lookup is a courtesy, so one that cannot be made raises
  // no toast (skipNotification); the server checks again when the agent is created.
  const [checkUsername] = useLazyQuery<{ agents: { checkAgentUsernameAvailable: { available: boolean; message?: string | null } } }>(CHECK_AGENT_USERNAME_AVAILABLE_QUERY, { fetchPolicy: 'network-only', errorPolicy: 'all' })
  const usernameField = form.field('username')
  const usernameBox = useUsernameBox({
    field: usernameField, getUsername: () => getValue('username'), disabled: isEdit,
    getLookupError: () => getValue('_usernameError'), setLookupError: (message) => setValue('_usernameError', message),
    lookup: async (username) => (await checkUsername({ variables: { username }, context: { skipNotification: true } })).data?.agents.checkAgentUsernameAvailable,
  })
  const showLevel = schemeType !== 'COMMISSION' && !isEdit
  return <Card title="Agent Details"><div className={styles.stack}>
    <div className={styles.fields}>
      {/* error: undefined when there is none. An empty string is "invalid" to the kit and drew the box red on load. */}
      <TextField label="Username" {...usernameField} {...(isEdit ? {} : usernameBox.inputProps)} disabled={isEdit} required={!isEdit} placeholder="e.g., agentjohn"
        error={form.errors.username || form.values._usernameError || undefined}
        help={isEdit ? 'Username cannot be changed' : usernameBox.checking ? 'Checking username…' : USERNAME_HELP} />
      {/* A new agent is created ACTIVE; the status is set here on the edit page (or from the agent's profile). */}
      {isEdit ? <Select label="Account Status" {...form.field('status')} layout="stacked" required options={[
        { value: 'ACTIVE', label: 'Active - Can login & operate' }, { value: 'INACTIVE', label: 'Inactive - Limited access' }, { value: 'SUSPENDED', label: 'Suspended - No access' },
      ]} /> : <PasswordField label="Password" {...form.field('password')} autoComplete="new-password" required placeholder="Enter password" help="At least 6 characters" />}
    </div>
    {/* The scheme is fixed once the agent exists: its rates, settlements and players all follow it. */}
    {!isAgent && <RadioGroup label="Scheme Type" variant="cards" {...form.field('schemeType')} onChange={chooseScheme} disabled={isEdit} required
      help={isEdit ? 'The scheme cannot be changed after the agent is created.' : undefined} options={[
      { value: 'SHARING', label: 'Sharing', description: 'Players deposit and withdraw themselves in the app. The agent earns a share of the revenue (GGR).' },
      { value: 'CREDIT', label: 'Credit', description: 'The agent deposits and withdraws chips for its downline. Players cannot deposit or withdraw in the app.' },
      { value: 'COMMISSION', label: 'Commission', description: 'The agent earns commission on its players’ activity.' },
    ]} />}
    {isAgent && <Notice tone="info">Scheme: {schemeType}. Sub-agents use the same revenue model.</Notice>}
    {(pickParent || showLevel) && <div className={styles.fields}>
      {pickParent && <Combobox label="Parent agent" value={parentAgentId} onChange={(value) => chooseParent(value)} options={parentOptions} clearable
        loading={agentsLoading} placeholder="None (top-level agent)" emptyText="No eligible agents" error={agentsError ? `Agents could not be loaded: ${agentsError.message}` : undefined}
        help={`Optional. Leave empty for a top-level agent. Lists active ${schemeType.toLowerCase()} agents${schemeType === 'COMMISSION' ? '' : ' below level 4'}.`} />}
      {showLevel && <Select label="Hierarchy Level" layout="stacked" value={String(form.values.levelIndex || '')}
        onChange={(value) => setValue('levelIndex', Number(value))} required error={form.errors.levelIndex}
        help={parentLevel > 0 ? `Parent is L${parentLevel}, select L${parentLevel + 1} or higher (auto-filled)` : 'Root — typically L1 (Super Master)'}
        options={['Super Master', 'Master', 'Agent', 'Sub Agent'].map((label, index) => ({ value: String(index + 1), label: `L${index + 1} ${label}`, disabled: parentLevel > 0 && index + 1 <= parentLevel }))} />}
    </div>}
    {shownDomains.length < productsOn(modulesOff).length && <Notice tone="info" title="Domain restriction">Only the selected parent's domains are available: {shownDomains.join(', ')}</Notice>}
    <CheckboxGroup label="Allowed Domains" variant="cards" {...domainsField} value={allowedDomainsOn(domainsField.value, modulesOff)}
      onChange={(next) => setValue('allowedDomains', keepHiddenDomains(next, getValue('allowedDomains'), modulesOff))} orientation="horizontal" required={!isEdit}
      help="Controls product visibility and new bets for this agent's players and sub-agents." options={shownDomains.map((domain) => ({ value: domain, label: domain[0].toUpperCase() + domain.slice(1) }))} />
  </div></Card>
}
