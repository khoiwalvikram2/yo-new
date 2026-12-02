import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { DocumentNode } from 'graphql'
import { useCurrentWhitelabel } from '@/shared/core/useWhitelabels'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Card } from '@/ui/components/Card'
import { Form } from '@/ui/components/Form'
import { Button } from '@/ui/components/Button'
import { Combobox } from '@/ui/components/Combobox'
import { Notice } from '@/ui/components/Notice'
import { useForm } from '@/ui/form/useForm'
import type { Path } from '@/ui/form/paths'
// The chips read and words only, not the module's barrel: the form needs no chips component.
import { useMyChipAccount } from '@/modules/chips/chipHooks'
import { OPENING_CHIPS_UPLINE_HINT } from '@/modules/chips/chipModel'
import BasicInfo from './components/BasicInfo'
import { PLAYER_TYPES, playerCreateSchema, playerCreateValues, type PlayerCreateValues } from './playerCreateModel'
import styles from './PlayerCreateForm.module.css'

export interface PlayerOwnerOption { value: string; label: string; description?: string }
/**
 * Create Player, for an admin and for an agent: one page, one Create button (owner, 2026-11-18). It asks for the
 * player type and what that type needs, full name, username, phone, password and, for an admin, the VIP tier.
 * There are no steps and no review, and nothing about betting: a new player starts with its upline's controls and
 * no limits of its own, which the server settles (playerCreateModel: adminPlayerInput, agentPlayerInput).
 *
 * The page shows no "created successfully" banner of its own (owner, 2026-11-18): the API client's notification
 * link already toasts the mutation's success message.
 */
export function PlayerCreateForm({ creator, phoneQuery, onSave, ownerOptions, ownersLoading = false, ownersError, focusFirstField = false }: {
  creator?: { id: string; username: string | null; schemeType: string }; phoneQuery?: DocumentNode
  onSave: (values: PlayerCreateValues) => Promise<void>
  /** Put the caret in the first field when the form appears (after a create, the form starts over). */
  focusFirstField?: boolean
  /** Agent mode: who will own the player, 'self' first and then the agent's active sub-agents. */
  ownerOptions?: PlayerOwnerOption[]; ownersLoading?: boolean; ownersError?: string
}) {
  const { whitelabel } = useCurrentWhitelabel()
  const agentMode = Boolean(creator)
  const schema = useMemo(() => playerCreateSchema(agentMode), [agentMode])
  const form = useForm({ schema, initialValues: playerCreateValues(whitelabel?.id, creator?.schemeType), onSubmit: onSave })
  const formRef = useRef(form); formRef.current = form
  const getValue = useCallback(<P extends Path<PlayerCreateValues>,>(name: P) => formRef.current.getValue(name), [])
  const panelForm = { ...form, getValue }
  const { setValue } = form
  // A CREDIT agent gives its own new player a credit reference and opening chips from its own free chips
  // (spec 2026-11-02 §4.4); a sub-agent's player starts at zero, because only the sub-agent moves its chips.
  const creditCreator = creator?.schemeType === 'CREDIT'
  const ownPlayer = form.values.targetAgentId === 'self'
  const myChips = useMyChipAccount({ skip: !creditCreator })
  const myFreeChips = creditCreator && ownPlayer ? myChips.account?.available ?? null : null
  useEffect(() => {
    if (agentMode && getValue('_chipsFree') !== myFreeChips) setValue('_chipsFree', myFreeChips)
  }, [agentMode, myFreeChips, getValue, setValue])
  const eyebrow = usePageEyebrow()
  const workspaceRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focusFirstField) workspaceRef.current?.querySelector<HTMLElement>('select, input:not([type="hidden"]), textarea')?.focus()
  }, [focusFirstField])
  // The player type in words ("Agent Credit Player"), not its code.
  const playerTypeLabel = PLAYER_TYPES.find((type) => type.value === form.values.playerType)?.label ?? form.values.playerType
  return <Page maxWidth="wide"><PageHeader title={agentMode ? 'Create New Player' : 'Create Player'} eyebrow={eyebrow}
    sub={agentMode ? 'Create a player account under your agency' : 'Set up a new player account'} back={{ to: '/players', label: 'Back to Players' }} />
    <div className={styles.workspace} ref={workspaceRef}>
      <Form onSubmit={form.handleSubmit} errorAnnouncement={form.errorAnnouncement} errorAnnouncementRevision={form.errorAnnouncementRevision}>
        <fieldset className={styles.fieldset} disabled={form.submitting}>
          <div className={styles.stack}>
            {agentMode && (ownerOptions ? <Card title="Create Player For"><div className={styles.stack}>
              <Combobox label="Player owner" value={form.values.targetAgentId || 'self'} onChange={(value) => setValue('targetAgentId', value || 'self')}
                options={ownerOptions} loading={ownersLoading} required help={`Yourself or one of your active sub-agents. Player type: ${playerTypeLabel}.`} />
              {creditCreator && !ownPlayer && <Notice tone="info">The player starts with no chips and a credit reference of 0. {OPENING_CHIPS_UPLINE_HINT}</Notice>}
            </div></Card> :
              <Notice tone="info" title="Create Player For">Direct — Myself ({creator?.username || 'Agent'}). Player type: {playerTypeLabel}.</Notice>)}
            {agentMode && ownersError && <Notice tone="warn" title="Sub-agents unavailable">{ownersError}. The player can still be created for yourself.</Notice>}
            <BasicInfo form={panelForm} agentMode={agentMode} phoneQuery={phoneQuery} />
          </div>
        </fieldset>
        {form.formError && <Notice tone="error">{form.formError}</Notice>}
        <div className={styles.footer}>
          <div className={styles.actions}>
            <Button variant="primary" type="submit" loading={form.submitting}>Create Player</Button>
          </div>
        </div>
      </Form>
    </div>
  </Page>
}
