/**
 * The OTP Providers page's add / edit drawer, with the stored-credential help its secret fields show.
 */
import { useId, useMemo, useRef, type MutableRefObject } from 'react'
import { IconCheck, IconInfoCircle, IconLock, IconRotate } from '@tabler/icons-react'
import { OTP_PROVIDER_OPTIONS } from '@/shared/constants/otp'
import { Button } from '@/ui/components/Button'
import { Drawer } from '@/ui/components/Drawer'
import { Form, FormField, FormSection } from '@/ui/components/Form'
import { strokeFor } from '@/ui/components/icons'
import { NumberField } from '@/ui/components/NumberField'
import { PasswordField } from '@/ui/components/PasswordField'
import { Select } from '@/ui/components/Select'
import { Badge } from '@/ui/components/Badge'
import { StatusPill } from '@/ui/components/StatusPill'
import { Switch } from '@/ui/components/Switch'
import { TextField } from '@/ui/components/TextField'
import { useForm, type FormApi } from '@/ui/form/useForm'
import {
  credentialPlaceholder,
  drawerHint,
  drawerSub,
  drawerTitle,
  getMaskedValue,
  metaFieldsFor,
  metaPlaceholder,
  otpProviderSchema,
  secretFieldsFor,
  submitLabel,
  withProvider,
  type DrawerMode,
  type MetaFieldName,
  type OtpFormValues,
  type OtpProviderRow,
  type SecretFieldName,
} from './otpProvidersModel'
import styles from './OtpProvidersPage.module.css'

/** A stored credential: the legacy "Stored" tag and its lock line, then the variable name. */
function StoredCredentialHelp({ description }: { description?: string }) {
  return (
    <span className={styles.storedHelp}>
      <StatusPill tone="info" icon={<IconCheck size={11} stroke={strokeFor(11)} />}>
        Stored
      </StatusPill>
      <span className={styles.keepNote}>
        <IconLock size={12} stroke={strokeFor(12)} aria-hidden="true" />
        Leave blank to keep existing value
      </span>
      {description ? <span className={styles.envName}>{description}</span> : null}
    </span>
  )
}

interface OtpProviderDrawerProps {
  mode: DrawerMode
  record: OtpProviderRow | null
  initialValues: OtpFormValues
  saving: boolean
  onSubmit: (values: OtpFormValues) => Promise<void>
  onClose: () => void
}

/* The drawer has no mockup drawing; its frame is the kit Drawer (.drawer, .dr-* M:1136-1167) and its fields wear
   the .searchfield face (M:693-701). The page-local rules are marked BEYOND-MOCKUP in the module. */
export function OtpProviderDrawer({ mode, record, initialValues, saving, onSubmit, onClose }: OtpProviderDrawerProps) {
  const formId = `otp-provider-${useId().replace(/:/g, '')}`
  const providerRef = useRef<HTMLSelectElement | null>(null)
  const priorityRef = useRef<HTMLInputElement | null>(null)
  const schema = useMemo(() => otpProviderSchema(mode), [mode])
  // useForm reads its initial values on the first render only; the drawer mounts with them.
  const form: FormApi<OtpFormValues> = useForm<OtpFormValues>({ schema, initialValues, onSubmit })
  const { values } = form
  const provider = mode === 'edit' && record ? record.provider : values.provider
  const metaFields = metaFieldsFor(values.provider)
  const credentialFields = secretFieldsFor(values.provider)
  const providerBinding = form.field('provider')
  // Create starts in the provider choice; edit (the provider is fixed) in Priority.
  const initialFocus: MutableRefObject<HTMLElement | null> = mode === 'create' ? providerRef : priorityRef

  // A text field the admin has not touched holds `undefined` (it is then left out of the payload, as before).
  const text = (name: MetaFieldName | SecretFieldName) => {
    const binding = form.field(name)
    return {
      id: binding.id,
      name: binding.name,
      value: binding.value ?? '',
      onChange: (next: string) => binding.onChange(next),
      onBlur: binding.onBlur,
      error: binding.error,
    }
  }

  return (
    <Drawer
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title={
        <span className={styles.drawerTitle}>
          <span>{drawerTitle(mode, provider)}</span>
          {/* The legacy New / Edit tag; the title already says which, so it is not read twice. */}
          <Badge label={mode === 'create' ? 'New' : 'Edit'} aria-hidden="true" />
        </span>
      }
      sub={drawerSub(mode, provider)}
      initialFocus={initialFocus}
      footer={
        <div className={styles.drawerFoot}>
          <p className={styles.footHint}>
            <IconInfoCircle size={13} stroke={strokeFor(13)} aria-hidden="true" />
            <span>{drawerHint(mode)}</span>
          </p>
          <div className={styles.footActions}>
            <Button size="sm" icon={<IconRotate size={14} stroke={strokeFor(14)} />} onClick={() => form.reset()}>
              Reset
            </Button>
            <Button size="sm" onClick={onClose}>
              Cancel
            </Button>
            {/* In the drawer's footer, outside the form element, so it names its form. */}
            <Button
              size="sm"
              type="submit"
              form={formId}
              variant="primary"
              icon={<IconCheck size={14} stroke={strokeFor(14)} />}
              loading={saving || form.submitting}
            >
              {submitLabel(mode)}
            </Button>
          </div>
        </div>
      }
    >
      <Form
        id={formId}
        className={styles.drawerForm}
        onSubmit={form.handleSubmit}
        errorAnnouncement={form.errorAnnouncement}
        errorAnnouncementRevision={form.errorAnnouncementRevision}
      >
        <Select
          ref={providerRef}
          id={providerBinding.id}
          name="provider"
          layout="stacked"
          label="Provider type"
          options={OTP_PROVIDER_OPTIONS}
          value={values.provider}
          onChange={(next) => form.setValues(withProvider(form.values, next))}
          disabled={mode === 'edit'}
          required
          help="Choose the OTP service provider"
          error={providerBinding.error}
        />

        <FormSection title="Basic settings" description="Priority and activation status">
          <NumberField
            {...form.field('priority')}
            ref={priorityRef}
            label="Priority"
            min={0}
            step={1}
            help="Lower numbers have higher priority"
          />
          <FormField label="Status">
            <span className={styles.statusRow}>
              <Switch
                label="Active"
                hideLabel
                checked={values.active}
                onChange={(checked) => form.setValue('active', checked)}
              />
              <span className={styles.statusText}>{values.active ? 'Active' : 'Inactive'}</span>
            </span>
          </FormField>
        </FormSection>

        {metaFields.length > 0 ? (
          <FormSection
            title="Delivery metadata"
            description={
              <>
                Details the provider uses to render or route OTP messages
                {/* The legacy info tooltip, now visible text. */}
                <span className={styles.sectionNote}>
                  <IconInfoCircle size={13} stroke={strokeFor(13)} aria-hidden="true" />
                  Sender IDs, templates, and regions vary per provider
                </span>
              </>
            }
          >
            {metaFields.map((field) => (
              <TextField
                key={field.name}
                {...text(field.name)}
                label={field.label}
                placeholder={metaPlaceholder(field)}
                help={field.description}
                required={mode === 'create'}
              />
            ))}
          </FormSection>
        ) : null}

        <FormSection
          title="Credential secrets"
          description="Rotate keys periodically and store production values securely"
          cols={{ base: 1 }}
        >
          {credentialFields.map((field) => {
            const masked = getMaskedValue(record, field.name)
            const shared = {
              ...text(field.name),
              label: field.label,
              placeholder: credentialPlaceholder(field, masked),
              help: masked ? <StoredCredentialHelp description={field.description} /> : field.description,
              required: mode === 'create' && !masked,
            }
            // The legacy page masked every credential but the 2Factor Number, which stays a plain text field.
            return field.type === 'text' ? (
              <TextField key={field.name} {...shared} autoComplete="off" />
            ) : (
              <PasswordField key={field.name} {...shared} autoComplete="new-password" />
            )
          })}
        </FormSection>
      </Form>
    </Drawer>
  )
}


