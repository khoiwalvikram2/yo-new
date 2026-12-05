/**
 * The CRM Users page's four dialogs (create, edit, reset password, roles), each mounted with the record it edits.
 */
import { useId, useRef, type ReactNode } from 'react'
import { IconAlertCircle } from '@tabler/icons-react'
import { Button } from '@/ui/components/Button'
import { Dialog } from '@/ui/components/Dialog'
import { Form } from '@/ui/components/Form'
import { MultiSelect } from '@/ui/components/MultiSelect'
import { Notice } from '@/ui/components/Notice'
import { PasswordField } from '@/ui/components/PasswordField'
import { TextField } from '@/ui/components/TextField'
import { strokeFor } from '@/ui/components/icons'
import { useForm, type FormApi } from '@/ui/form/useForm'
import {
  EMPTY_CREATE_USER,
  EMPTY_RESET_PASSWORD,
  assignRoleOptions,
  createRoleOptions,
  createUserSchema,
  editTitle,
  editUserInitialValues,
  editUserSchema,
  resetPasswordSchema,
  resetTitle,
  rolesInitialValues,
  rolesSchema,
  rolesTitle,
  type CreateUserValues,
  type CrmRoleRow,
  type CrmUserRow,
  type EditUserValues,
  type ResetPasswordValues,
  type RolesValues,
} from './crmUsersModel'
import styles from './CrmUsersPage.module.css'

const ICON_SIZE = 18

interface DialogFrameProps {
  title: string
  description?: string
  formId: string
  submitLabel: string
  busy: boolean
  initialFocus: { current: HTMLInputElement | null }
  onClose: () => void
  children: ReactNode
}

/** The legacy Modal frame: title, optional paragraph, Cancel and the OK action in the footer. */
function DialogFrame({ title, description, formId, submitLabel, busy, initialFocus, onClose, children }: DialogFrameProps) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title={title}
      description={description}
      size="md"
      initialFocus={initialFocus as { current: HTMLElement | null }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {/* In the dialog's footer, outside the form element, so it names its form. */}
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {submitLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  )
}

function useFormId(prefix: string): string {
  return `${prefix}-${useId().replace(/:/g, '')}`
}

/** What a thrown mutation said (legacy: nothing was shown and the dialog stayed open). */
function FormErrorNotice({ message }: { message: string | undefined }) {
  if (!message) return null
  return (
    <Notice tone="error" icon={<IconAlertCircle size={ICON_SIZE} stroke={strokeFor(ICON_SIZE)} />}>
      {message}
    </Notice>
  )
}

export function CreateUserDialog({
  roles,
  creating,
  onSubmit,
  onClose,
}: {
  roles: readonly CrmRoleRow[]
  creating: boolean
  onSubmit: (values: CreateUserValues) => Promise<void>
  onClose: () => void
}) {
  const formId = useFormId('crm-new-user')
  const nameRef = useRef<HTMLInputElement>(null)
  const form: FormApi<CreateUserValues> = useForm<CreateUserValues>({
    schema: createUserSchema,
    initialValues: EMPTY_CREATE_USER,
    onSubmit,
  })

  return (
    <DialogFrame
      title="New CRM user"
      description="They sign in at the CRM, not here. Give them the password directly — they will be asked to choose their own the first time they sign in."
      formId={formId}
      submitLabel="Create"
      busy={creating || form.submitting}
      initialFocus={nameRef}
      onClose={onClose}
    >
      <Form
        id={formId}
        className={styles.form}
        onSubmit={form.handleSubmit}
        errorAnnouncement={form.errorAnnouncement}
        errorAnnouncementRevision={form.errorAnnouncementRevision}
      >
        <FormErrorNotice message={form.formError} />
        {/* Required is announced (aria-required) but not marked: the legacy forms hid required marks. */}
        <TextField {...form.field('name')} ref={nameRef} label="Name" placeholder="Asha Menon" aria-required />
        <TextField {...form.field('username')} label="Username" placeholder="asha" autoComplete="off" aria-required />
        <PasswordField {...form.field('password')} label="Password" autoComplete="new-password" aria-required />
        <TextField {...form.field('email')} label="Email" />
        <MultiSelect
          {...form.field('roleIds')}
          label="Roles"
          placeholder="Choose one or more"
          clearable
          options={createRoleOptions(roles)}
          help="Without a role they can sign in and do nothing."
        />
      </Form>
    </DialogFrame>
  )
}

export function EditUserDialog({
  user,
  onSubmit,
  onClose,
}: {
  user: CrmUserRow
  onSubmit: (values: EditUserValues) => Promise<void>
  onClose: () => void
}) {
  const formId = useFormId('crm-edit-user')
  const nameRef = useRef<HTMLInputElement>(null)
  const form: FormApi<EditUserValues> = useForm<EditUserValues>({
    schema: editUserSchema,
    // useForm reads its initial values on the first render only; the dialog mounts with the record.
    initialValues: editUserInitialValues(user),
    onSubmit,
  })

  return (
    <DialogFrame
      title={editTitle(user.name)}
      formId={formId}
      submitLabel="Save"
      busy={form.submitting}
      initialFocus={nameRef}
      onClose={onClose}
    >
      <Form
        id={formId}
        className={styles.form}
        onSubmit={form.handleSubmit}
        errorAnnouncement={form.errorAnnouncement}
        errorAnnouncementRevision={form.errorAnnouncementRevision}
      >
        <FormErrorNotice message={form.formError} />
        <TextField {...form.field('name')} ref={nameRef} label="Name" aria-required />
        <TextField {...form.field('email')} label="Email" />
        <TextField {...form.field('phone')} label="Phone" />
      </Form>
    </DialogFrame>
  )
}

export function ResetPasswordDialog({
  user,
  resetting,
  onSubmit,
  onClose,
}: {
  user: CrmUserRow
  resetting: boolean
  onSubmit: (values: ResetPasswordValues) => Promise<void>
  onClose: () => void
}) {
  const formId = useFormId('crm-reset-password')
  const passwordRef = useRef<HTMLInputElement>(null)
  const form: FormApi<ResetPasswordValues> = useForm<ResetPasswordValues>({
    schema: resetPasswordSchema,
    initialValues: EMPTY_RESET_PASSWORD,
    onSubmit,
  })

  return (
    <DialogFrame
      title={resetTitle(user.name)}
      description="They will have to choose a new one the first time they sign in with it, so a password you send over chat cannot stay in use."
      formId={formId}
      submitLabel="Reset"
      busy={resetting || form.submitting}
      initialFocus={passwordRef}
      onClose={onClose}
    >
      <Form
        id={formId}
        className={styles.form}
        onSubmit={form.handleSubmit}
        errorAnnouncement={form.errorAnnouncement}
        errorAnnouncementRevision={form.errorAnnouncementRevision}
      >
        <FormErrorNotice message={form.formError} />
        <PasswordField
          {...form.field('newPassword')}
          ref={passwordRef}
          label="New password"
          autoComplete="new-password"
          aria-required
        />
      </Form>
    </DialogFrame>
  )
}

export function RolesDialog({
  user,
  roles,
  onSubmit,
  onClose,
}: {
  user: CrmUserRow
  roles: readonly CrmRoleRow[]
  onSubmit: (values: RolesValues) => Promise<void>
  onClose: () => void
}) {
  const formId = useFormId('crm-user-roles')
  const rolesRef = useRef<HTMLInputElement>(null)
  const form: FormApi<RolesValues> = useForm<RolesValues>({
    schema: rolesSchema,
    // useForm reads its initial values on the first render only; the dialog mounts with the record.
    initialValues: rolesInitialValues(user),
    onSubmit,
  })

  return (
    <DialogFrame
      title={rolesTitle(user.name)}
      formId={formId}
      submitLabel="Save"
      busy={form.submitting}
      initialFocus={rolesRef}
      onClose={onClose}
    >
      <Form
        id={formId}
        className={styles.form}
        onSubmit={form.handleSubmit}
        errorAnnouncement={form.errorAnnouncement}
        errorAnnouncementRevision={form.errorAnnouncementRevision}
      >
        <FormErrorNotice message={form.formError} />
        <MultiSelect {...form.field('roleIds')} ref={rolesRef} label="Roles" clearable options={assignRoleOptions(roles)} />
      </Form>
    </DialogFrame>
  )
}
