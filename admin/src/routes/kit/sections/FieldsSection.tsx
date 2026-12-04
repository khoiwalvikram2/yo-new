import { useEffect, useRef, useState } from 'react'
import { KitSection, type KitSectionMeta } from '../KitSection'
import { Button } from '../../../ui/components/Button'
import { Form, FormField } from '../../../ui/components/Form'
import { FormBar } from '../../../ui/components/FormBar'
import { FormChecklist } from '../../../ui/components/FormChecklist'
import { NumberField } from '../../../ui/components/NumberField'
import { PasswordField } from '../../../ui/components/PasswordField'
import { SearchField } from '../../../ui/components/SearchField'
import { TextField } from '../../../ui/components/TextField'
import { Textarea } from '../../../ui/components/Textarea'
import styles from '../KitPreviewPage.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'fields', title: 'Text fields', order: 30 }

const STATES = ['Rest', 'Focus', 'Filled', 'Error', 'Disabled'] as const
type State = (typeof STATES)[number]

const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 'var(--sp-4)', width: '100%' } as const
const noop = () => {}

function stateProps(state: State) {
  return {
    disabled: state === 'Disabled',
    error: state === 'Error' ? 'Say what to do about it.' : undefined,
  }
}

export default function FieldsSection() {
  const [text, setText] = useState<Record<State, string>>({ Rest: '', Focus: '', Filled: 'Cricket night', Error: '', Disabled: 'Locked' })
  const [area, setArea] = useState('A short description.')
  const [pass, setPass] = useState('hunter22')
  const [find, setFind] = useState('')
  const [amountA, setAmountA] = useState<number | null>(10000)
  const [amountB, setAmountB] = useState<number | null>(150000)
  const [stepped, setStepped] = useState<number | null>(3)
  const focusRef = useRef<HTMLInputElement>(null)
  useEffect(() => focusRef.current?.focus({ preventScroll: true }), [])
  const [left, setLeft] = useState(2)
  const gaps = Array.from({ length: left }, (_, i) => ({ label: ['name it', 'pick a date'][i] ?? 'finish it', onJump: noop }))
  const items = ['Name', 'Date', 'Odds', 'Limits', 'Rules'].map((label, i) => ({ label, done: i % 2 === 1, onJump: noop }))

  return (
    <KitSection id={meta.id} title={meta.title} note="Each field at rest, focused, filled, in error and disabled; the amount field; Optional; the form bar and checklist.">
      <div className={styles.row}>
        <span className={styles.label}>Text</span>
        <div style={grid}>
          {STATES.map((state) => (
            <TextField
              key={state}
              ref={state === 'Focus' ? focusRef : undefined}
              label={state}
              value={text[state]}
              onChange={(v) => setText((t) => ({ ...t, [state]: v }))}
              placeholder="Placeholder"
              help={state === 'Rest' ? 'A hint sits below.' : undefined}
              {...stateProps(state)}
            />
          ))}
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Textarea</span>
        <div style={grid}>
          {STATES.map((state) => (
            <Textarea key={state} label={state} value={state === 'Filled' ? area : ''} onChange={setArea} placeholder="Placeholder" {...stateProps(state)} />
          ))}
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Password</span>
        <div style={grid}>
          {STATES.map((state) => (
            <PasswordField key={state} autoComplete="off" label={state} value={state === 'Filled' ? pass : ''} onChange={setPass} placeholder="Placeholder" {...stateProps(state)} />
          ))}
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Search</span>
        <div style={grid}>
          <SearchField label="Search" value={find} onChange={setFind} placeholder="Search players" />
          <SearchField label="Search filled" value="Rahul" onChange={noop} />
          <SearchField label="Search disabled" value="" onChange={noop} disabled placeholder="Search players" />
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Number</span>
        <div style={grid}>
          <NumberField label="Stepper" value={stepped} onChange={setStepped} stepper min={0} max={10} />
          <NumberField label="Stepper disabled" value={2} onChange={noop} stepper disabled />
          <NumberField label="Stepper error" value={null} onChange={noop} stepper error="Pick at least 1." />
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Amount</span>
        <div style={grid}>
          <NumberField label="Amount (type 10k)" amount grouping="en-IN" prefix="₹" value={amountA} onChange={setAmountA} />
          <NumberField label="Amount (type 1.5L)" amount grouping="en-IN" prefix="₹" value={amountB} onChange={setAmountB} />
          <NumberField label="Amount (type 1.5m)" amount grouping="en-US" prefix="$" value={null} onChange={noop} help="Try letters, then leave the field." />
        </div>
      </div>
      <Form marks="optional" aria-label="Optional marking" onSubmit={(e) => e.preventDefault()}>
        <div className={styles.row}>
          <span className={styles.label}>Optional</span>
          <div style={grid}>
            <TextField label="Name" value="Ravi" onChange={noop} required />
            <TextField label="Nickname" value="" onChange={noop} />
            <Textarea label="Notes" value="" onChange={noop} optional />
            <FormField label="Channels" required><span>One or more</span></FormField>
            <FormField label="Tags"><span>Any</span></FormField>
          </div>
        </div>
      </Form>
      <div className={styles.row}>
        <span className={styles.label}>Asterisk</span>
        <div style={grid}><TextField label="Name" value="" onChange={noop} required /></div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Form bar</span>
        <div style={{ width: '100%', display: 'grid', gap: 'var(--sp-3)' }}>
          <FormBar remaining={gaps} submitLabel="Create" onSubmit={noop} onCancel={noop} />
          <FormBar remaining={[]} submitLabel="Create" onSubmit={noop} onCancel={noop} />
          <Button variant="secondary" onClick={() => setLeft((n) => (n === 2 ? 1 : 2))} style={{ justifySelf: 'start' }}>
            {left} left (toggle)
          </Button>
        </div>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Checklist</span>
        <FormChecklist title="Before you save" items={items} />
      </div>
    </KitSection>
  )
}
