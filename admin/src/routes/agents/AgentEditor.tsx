import { useCallback, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { Form } from '@/ui/components/Form'
import { Button } from '@/ui/components/Button'
import { Notice } from '@/ui/components/Notice'
import { useForm } from '@/ui/form/useForm'
import type { Path } from '@/ui/form/paths'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { agentEditorSchema, agentEditorValues, type AgentRecord, type AgentEditorValues } from './agentEditorModel'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import BasicInfo from './components/BasicInfo'
import SchemeConfig from './components/SchemeConfig'
import styles from './AgentEditor.module.css'

/**
 * Create Agent and Edit Agent: one page, one button (owner, 2026-11-18). No steps and no review.
 *
 * Creating asks for the username, the password, the scheme type, the parent agent, the hierarchy level, the
 * allowed domains and the scheme configuration: a rate per allowed domain, a CREDIT agent's credit reference and
 * opening chips, a COMMISSION agent's cross-domain tally. Nothing else: the agent is created ACTIVE in the
 * whitelabel's base currency, with no phone. Editing shows the same page for what can still change (domains,
 * rates, tally) and is the one place this form sets the account status.
 */
export function AgentEditor({ record, onSave }: { record?: AgentRecord; onSave: (values: AgentEditorValues) => Promise<void> }) {
  const navigate = useNavigate()
  const eyebrow = usePageEyebrow()
  const isEdit = Boolean(record)
  // The rate checks skip a product switched off for the whitelabel: its field is not on screen (owner 2026-12-10).
  const modulesOff = useModulesOff()
  const schema = useMemo(() => agentEditorSchema(isEdit, modulesOff), [isEdit, modulesOff])
  const form = useForm({ schema, initialValues: agentEditorValues(record), onSubmit: onSave })
  const formRef = useRef(form)
  formRef.current = form
  // The kit getter is recreated each render. Effects in these form panels need
  // a stable getter so seeding/availability checks do not restart on each edit.
  const getValue = useCallback(<P extends Path<AgentEditorValues>,>(name: P) => formRef.current.getValue(name), [])
  const panelForm = { ...form, getValue }
  return <Page maxWidth="wide"><PageHeader title={isEdit ? 'Edit Agent' : 'Create Agent'} eyebrow={eyebrow}
    sub={isEdit ? 'Update agent account settings and configuration' : 'Set up a new agent account'} back={{ to: '/agents', label: 'Back to Agents' }} />
    <div className={styles.workspace}>
      <Form onSubmit={form.handleSubmit} errorAnnouncement={form.errorAnnouncement} errorAnnouncementRevision={form.errorAnnouncementRevision}>
        <fieldset className={styles.fieldset} disabled={form.submitting}>
          <div className={styles.stack}>
            <BasicInfo form={panelForm} isEdit={isEdit} />
            <SchemeConfig form={panelForm} isEdit={isEdit} />
          </div>
        </fieldset>
        {form.formError && <Notice tone="error">{form.formError}</Notice>}
        <div className={styles.footer}><div className={styles.actions}>
          <Button aria-disabled={form.submitting} onClick={() => navigate('/agents')}>Cancel</Button>
          <Button type="submit" variant="primary" loading={form.submitting}>{isEdit ? 'Update Agent' : 'Create Agent'}</Button>
        </div></div>
      </Form>
    </div>
  </Page>
}
