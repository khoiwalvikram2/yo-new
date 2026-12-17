import { useEffect, useMemo } from 'react'
import { gql, useQuery } from '@apollo/client'
import { useAuthStore } from '@/shared/core/authStore'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { allowedDomainsOn } from '@/shared/core/adminModules'
import { useCurrentWhitelabel } from '@/shared/core/useWhitelabels'
// The chips reads and words only, not the module's barrel: the form needs no chips component.
import { useChipAccount, useChipPool } from '@/modules/chips/chipHooks'
import { OPENING_CHIPS_UPLINE_HINT } from '@/modules/chips/chipModel'
import { Card } from '@/ui/components/Card'
import { NumberField } from '@/ui/components/NumberField'
import { Switch } from '@/ui/components/Switch'
import { CheckboxGroup } from '@/ui/components/CheckboxGroup'
import { Button } from '@/ui/components/Button'
import { Notice } from '@/ui/components/Notice'
import { Meter } from '@/ui/components/Meter'
import type { FormApi } from '@/ui/form/useForm'
import { givesOpeningChips, tallyIsOn, type AgentEditorValues, type AgentParentOption, type AgentRate, type RateCaps } from '../agentEditorModel'
import { PARENT_AGENT_QUERY } from './agentEditorQueries'
import styles from '../AgentEditor.module.css'

const AgentsQuery = gql`
  query GetSharingAgents($schemeType: AgentScheme) {
    agents {
      agentsPage(schemeType: $schemeType, limit: 100, includeStats: false) {
        items {
          id
          username
          levelIndex
          schemeType
          allowedDomains
          sharingRates {
            domain
            rate
          }
        }
      }
    }
  }
`;

const SubAgentsQuery = gql`
  query GetSubAgents($parentAgentId: ID!) {
    agents {
      agentsPage(parentAgentId: $parentAgentId, limit: 100, includeStats: false) {
        items {
          id
          username
          levelIndex
          schemeType
          allowedDomains
          sharingRates {
            domain
            rate
          }
        }
      }
    }
  }
`;

const LoggedInAgentQuery = gql`
  query GetLoggedInAgent($id: ID!) {
    agents {
      agentProfile(id: $id) {
        id
        username
        levelIndex
        schemeType
        allowedDomains
        sharingRates {
          domain
          rate
        }
      }
    }
  }
`;

const WhitelabelQuery = gql`
  query GetWhitelabel($id: ID!) {
    whitelabel(id: $id) {
      id
      sharingRates {
        domain
        rate
      }
    }
  }
`;
interface ParentData { agents: { agentsPage?: { items: AgentParentOption[] }; agentProfile?: AgentParentOption } }
export default function SchemeConfig({ form, isEdit = false }: { form: FormApi<AgentEditorValues>; isEdit?: boolean }) {
  const agent = useAuthStore((state) => state.agent)
  const roles = useAuthStore((state) => state.roles)
  const { whitelabel } = useCurrentWhitelabel()
  const { schemeType, parentAgentId, tallyEnabled } = form.values
  const { setValue, getValue } = form
  // A product switched off for the whitelabel has no rate card and no tally choice; the agent keeps its rate and its
  // tally domain unseen, unchanged (owner 2026-12-10).
  const modulesOff = useModulesOff()
  const allDomains = form.values.allowedDomains
  const allowedDomains = useMemo(() => allowedDomainsOn(allDomains, modulesOff), [allDomains, modulesOff])
  const hiddenTally = form.values.tallyDomains.filter((domain) => !allowedDomainsOn([domain], modulesOff).length)
  const isAgent = Boolean(agent && ['SHARING', 'CREDIT', 'COMMISSION'].includes(agent.schemeType))
  // A root SHARING/CREDIT agent's share is capped by the whitelabel's, for whoever creates it (the server applies
  // it to every admin): it used to be read for a role named "whitelabel" only. Where the brand has no sharing for a
  // domain the server refuses any share, except to a Super Admin (and in the core tenant), who has no cap there.
  const isSuperAdmin = roles.some((role) => role === 'Super Admin' || role.toLowerCase() === 'super_admin' || (role.toLowerCase().includes('super') && role.toLowerCase().includes('admin')))
  const whitelabelQuerySkip = isAgent || !whitelabel?.id || whitelabel.id === 'default'
  const { data: whitelabelData, loading: whitelabelLoading, error: whitelabelError } = useQuery<{ whitelabel: { sharingRates?: AgentRate[] } }>(WhitelabelQuery, {
    variables: { id: whitelabel?.id || '' }, skip: whitelabelQuerySkip, fetchPolicy: 'network-only',
  })
  // Only a fallback for finding the parent when the by-id read has not answered; nothing to find without a parent.
  const { data: agentsData } = useQuery<ParentData>(AgentsQuery, {
    variables: { schemeType: schemeType === 'SHARING' || schemeType === 'CREDIT' ? schemeType : undefined }, skip: (schemeType !== 'SHARING' && schemeType !== 'CREDIT') || !parentAgentId, fetchPolicy: 'network-only',
  })
  const { data: loggedInAgentData } = useQuery<ParentData>(LoggedInAgentQuery, {
    variables: { id: agent?.id }, skip: !agent?.id || schemeType === 'COMMISSION' || (agent.schemeType !== 'SHARING' && agent.schemeType !== 'CREDIT'),
  })
  const { data: subAgentsData } = useQuery<ParentData>(SubAgentsQuery, {
    variables: { parentAgentId: agent?.id }, skip: !agent?.id || schemeType === 'COMMISSION' || (agent.schemeType !== 'SHARING' && agent.schemeType !== 'CREDIT'),
  })
  const parentIdForRates = parentAgentId || (isAgent && agent?.id ? agent.id : null)
  const parentAgentQuerySkip = !parentIdForRates || !['SHARING', 'CREDIT', 'COMMISSION'].includes(schemeType)
  const { data: parentAgentData, loading: parentAgentLoading, error: parentAgentError } = useQuery<ParentData>(PARENT_AGENT_QUERY, {
    variables: { id: parentIdForRates }, skip: parentAgentQuerySkip, fetchPolicy: 'network-only',
  })
  const isParentRateLoading = isAgent && (parentAgentLoading || (!parentAgentData && !parentAgentQuerySkip) || (parentAgentQuerySkip && !parentIdForRates))
  // An admin's chosen parent: its rates are the caps, so until they are in (or when they could not be read) the rates
  // wait. On one page Create was a click away while they were on their way, and an agent was created whose rate the
  // server then refused.
  const adminParentPending = !isAgent && Boolean(parentAgentId) && !parentAgentQuerySkip && (parentAgentLoading || parentAgentData?.agents.agentProfile?.id !== parentAgentId)
  const ratesWait = isParentRateLoading || adminParentPending
  const sharingAgents = useMemo(() => {
    let options = (agentsData?.agents.agentsPage?.items || []).filter((option) => option.schemeType === schemeType)
    if (agent && (agent.schemeType === 'SHARING' || agent.schemeType === 'CREDIT')) {
      const profile = loggedInAgentData?.agents.agentProfile
      const children = (subAgentsData?.agents.agentsPage?.items || []).filter((option) => option.schemeType === schemeType)
      options = profile?.schemeType === schemeType ? [profile, ...children] : agent.schemeType === schemeType ? [agent as AgentParentOption, ...children] : children
    }
    return options
  }, [agentsData, loggedInAgentData, subAgentsData, agent, schemeType])
  const parent = sharingAgents.find((option) => option.id === parentAgentId)
  const fetchedParent = parentAgentData?.agents.agentProfile
  const parentForRates = fetchedParent && (fetchedParent.id === parentAgentId || fetchedParent.id === agent?.id) ? fetchedParent : parent
  const caps = useMemo<RateCaps>(() => {
    const limits: RateCaps['limits'] = {}
    const missingWhitelabelDomains: string[] = []
    for (const domain of allowedDomains) {
      if (schemeType === 'COMMISSION') {
        const parentRate = parentForRates?.commissionRates?.find((rate) => rate.domain === domain)
        limits[domain] = parentRate ? Number(parentRate.rate) : isAgent ? 0 : null
      } else {
        const parentRate = parentForRates?.sharingRates?.find((rate) => rate.domain === domain)
        // whitelabel.sharingRates answers 0 for a domain that was never configured: 0 or absent both mean "not configured".
        const whitelabelRate = whitelabelData?.whitelabel.sharingRates?.find((rate) => rate.domain === domain && Number(rate.rate) > 0)
        // null: nothing caps the rate below 100 (a Super Admin's root agent where the brand has no sharing, or the core
        // tenant). The form then says "From 0 to 100%", not "up to 100%: the whitelabel's sharing".
        limits[domain] = parentForRates ? parentRate?.rate ?? (isAgent ? 0 : 100) : isAgent ? 0 : !whitelabelQuerySkip && whitelabelRate ? whitelabelRate.rate : null
        if (!parentForRates && !whitelabelQuerySkip && !whitelabelRate && !isSuperAdmin) missingWhitelabelDomains.push(domain)
      }
    }
    // Until the whitelabel's rates are in, a root agent's caps are unknown: hold the rates rather than guess.
    const whitelabelPending = !parentForRates && schemeType !== 'COMMISSION' && !whitelabelQuerySkip && (whitelabelLoading || !whitelabelData)
    // Whose limit the caps are, for the words only: the parent agent's own rate, or the whitelabel's sharing.
    const owner: RateCaps['owner'] = parentForRates ? 'parent' : schemeType !== 'COMMISSION' && !whitelabelQuerySkip ? 'whitelabel' : null
    return { limits, blocked: ratesWait || whitelabelPending, missingWhitelabelDomains: whitelabelPending ? [] : missingWhitelabelDomains, owner }
  }, [allowedDomains, schemeType, parentForRates, isAgent, isSuperAdmin, whitelabelData, whitelabelLoading, whitelabelQuerySkip, ratesWait])
  useEffect(() => {
    if (JSON.stringify(getValue('_caps')) !== JSON.stringify(caps)) setValue('_caps', caps)
  }, [caps, setValue, getValue])
  useEffect(() => {
    // Tally is not touched here: a new agent defaults it in its initial values, and an edit keeps the stored setting.
    if (!isEdit && agent && agent.schemeType === schemeType && schemeType !== 'COMMISSION' && !getValue('parentAgentId')) setValue('parentAgentId', agent.id)
  }, [isEdit, schemeType, agent, setValue, getValue])
  // A new CREDIT agent's opening chips come from its parent (spec 2026-11-02 §4.4), and only its direct parent
  // gives them (decision 3): an agent from its own free chips, an admin from the whitelabel pool for a root
  // agent. Under a parent an admin picked, that agent deposits after the account exists, so the field is not
  // offered. The free chips are read only while they can be given.
  const offersChips = schemeType === 'CREDIT' && !isEdit
  const opensWithChips = offersChips && givesOpeningChips(form.values, agent)
  const chipsParentId = parentIdForRates
  const parentChips = useChipAccount('AGENT', chipsParentId, { skip: !opensWithChips || !chipsParentId })
  const poolChips = useChipPool({ skip: !opensWithChips || Boolean(chipsParentId) || isAgent })
  const chipsFree = !opensWithChips ? null : chipsParentId ? parentChips.account?.available ?? null : poolChips.pool?.available ?? null
  const chipsSource = chipsParentId ? `${parentChips.account?.username || parentForRates?.username || 'the parent agent'}'s chips` : 'the whitelabel pool'
  useEffect(() => {
    if (getValue('_chipsFree') !== chipsFree) setValue('_chipsFree', chipsFree)
  }, [chipsFree, setValue, getValue])
  // An agent cannot change a sub-agent's tally (the API refuses it); it is shown read-only.
  const tallyReadOnly = isEdit && isAgent
  // Carry Forward Loss (owner 2026-12-14): an administrator's choice. An agent, creating or editing a sub-agent, only
  // sees it (carrying lowers what it pays that sub-agent, and the API refuses it).
  const carryForwardLoss = form.values.carryForwardLoss
  const carryWords = carryForwardLoss
    ? "When last week's commission went below zero, that loss comes off this week's. One week only: what this week cannot cover is forgiven."
    : "Every week stands alone: last week's loss is forgiven and this week's commission is paid in full."
  const rateKey = schemeType === 'COMMISSION' ? 'commissionRates' : 'sharingRates'
  // The line under a rate: its limit and whose it is, or the plain range when nothing caps it below 100.
  const capWords = caps.owner === 'parent' ? "the parent's rate" : caps.owner === 'whitelabel' ? "the whitelabel's sharing" : null
  const rateHelp = (domain: string) => {
    const cap = caps.limits[domain]
    return cap != null && capWords && !caps.missingWhitelabelDomains.includes(domain) ? `Up to ${cap.toFixed(2)}%: ${capWords}.` : 'From 0 to 100%.'
  }
  return <Card title="Scheme Configuration"><div className={styles.stack}>
    {!allowedDomains.length && (isEdit ? !allDomains.length && <Notice tone="info" title="All products disabled">Sports, Casino and Matka will be hidden for this agent branch. Existing settlements and refunds remain available.</Notice> : <Notice tone="info" title="Select Allowed Domains">Tick at least one Allowed Domain above: its rate is set here.</Notice>)}
    {parentAgentError && <Notice tone="error" title="Parent rate configuration unavailable">{parentAgentError.message}</Notice>}
    {whitelabelError && !parentForRates && schemeType !== 'COMMISSION' && <Notice tone="error" title="Whitelabel sharing rates unavailable">{whitelabelError.message}. Rates cannot be checked against the whitelabel's sharing, so they cannot be saved yet.</Notice>}
    {ratesWait && !parentAgentError && <Notice tone="warn">Please wait while we fetch the parent agent's rates to determine your maximum allowed rates.</Notice>}
    {allowedDomains.length > 0 && <div className={styles.rates}>{allowedDomains.map((domain) => {
      const rate = form.values[rateKey][domain] ?? null
      const maximum = caps.limits[domain] ?? 100
      return <Card key={domain} title={`${domain[0].toUpperCase() + domain.slice(1)} ${schemeType === 'COMMISSION' ? 'Commission' : 'Share Rate'}`} headingLevel={3}>
        <div className={styles.stack}>
          {/* No min/max on the field itself: the kit field clamps to them when it is left, without a visible word,
              so 70 typed under a 60% parent was saved as 60 (owner, 2026-11-19). The limits are the form's rules
              instead (agentEditorSchema): the number stays as typed and the field says why it is refused. */}
          <NumberField label={`${domain[0].toUpperCase() + domain.slice(1)} ${schemeType === 'COMMISSION' ? 'commission' : 'sharing'} rate`} {...form.field(`${rateKey}.${domain}`)}
            value={rate} precision={2} step={0.1} suffix="%" required disabled={ratesWait}
            help={rateHelp(domain)} />
          {caps.missingWhitelabelDomains.includes(domain) && <Notice tone="warn">Whitelabel has no sharing configured for {domain}. Cannot assign.</Notice>}
          {rate != null && <><span className={styles.secondary}>{schemeType === 'COMMISSION' ? 'Commission' : 'Share'}: {rate.toFixed(2)}%. Remaining: {maximum - rate >= 0 ? `${(maximum - rate).toFixed(2)}%` : '—'}</span>
            <Meter value={Math.min(rate, maximum)} /></>}
        </div>
      </Card>
    })}</div>}
    {offersChips && <Card title="Chips" headingLevel={3} sub={opensWithChips ? 'The chips the agent starts with' : 'Opening chips come from the upline agent'}>
      <div className={styles.stack}>
        {opensWithChips ? <NumberField label="Opening chips" {...form.field('openingChips')} value={form.values.openingChips} min={0} precision={2}
          help={`Optional. Deposited from ${chipsSource}${chipsFree != null ? ` (${Math.max(0, chipsFree).toFixed(2)} free)` : ''}. Leave blank to deposit later.`} />
          : <Notice tone="info">{OPENING_CHIPS_UPLINE_HINT}</Notice>}
      </div>
    </Card>}
    {schemeType === 'COMMISSION' && tallyReadOnly && <Card title="Cross-Domain Tally" headingLevel={3} sub="Combine commissions across selected domains">
      <p className={styles.secondary}>{tallyIsOn(tallyEnabled, form.values.tallyDomains) ? `On: ${allowedDomainsOn(form.values.tallyDomains, modulesOff).join(', ')}` : 'Off'}. Only an administrator can change the tally.</p>
    </Card>}
    {schemeType === 'COMMISSION' && !tallyReadOnly && <Card title="Cross-Domain Tally" headingLevel={3} sub="Combine commissions across selected domains">
      <div className={styles.stack}>
        <Switch label="Cross-Domain Tally" checked={tallyEnabled} onChange={(value) => setValue('tallyEnabled', value)} />
        {tallyEnabled && <>
          <div className={styles.actions}><Button size="sm" aria-disabled={form.values.tallyDomains.length - hiddenTally.length === allowedDomains.length} onClick={() => setValue('tallyDomains', [...allowedDomains, ...hiddenTally])}>Select All</Button>
            <Button size="sm" aria-disabled={form.values.tallyDomains.length === hiddenTally.length} onClick={() => setValue('tallyDomains', hiddenTally)}>Clear All</Button></div>
          <CheckboxGroup label="Select Domains for Tally" {...form.field('tallyDomains')} value={allowedDomainsOn(form.values.tallyDomains, modulesOff)}
            onChange={(next) => setValue('tallyDomains', [...next, ...hiddenTally])} options={allowedDomains.map((domain) => ({ value: domain, label: domain[0].toUpperCase() + domain.slice(1) }))} orientation="horizontal" />
        </>}
      </div>
    </Card>}
    {schemeType === 'COMMISSION' && <Card title="Carry Forward Loss" headingLevel={3} sub="Take last week's loss off this week's commission">
      <div className={styles.stack}>
        {isAgent
          ? <p className={styles.secondary}>{carryForwardLoss ? 'On' : 'Off'}. Only an administrator can change Carry Forward Loss.</p>
          : <Switch label="Carry Forward Loss" checked={carryForwardLoss} onChange={(value) => setValue('carryForwardLoss', value)} />}
        <p className={styles.secondary}>{carryWords}</p>
      </div>
    </Card>}
  </div></Card>
}
