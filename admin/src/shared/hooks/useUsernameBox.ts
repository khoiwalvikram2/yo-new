import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react'
import { USERNAME_MAX, USERNAME_MIN, cleanUsername } from '@/shared/utils/usernameRules'

export interface UsernameAvailability { available: boolean; message?: string | null }
export interface UsernameBoxOptions {
  /** The form's own binding for the field: what stores a value and what marks the field left. */
  field: { onChange: (value: string) => void; onBlur: () => void }
  /** The value as the form holds it now (not the one of the render the handler was made in). */
  getUsername: () => string
  /** What the last lookup answered, and where the next answer goes ('' when the name is free). */
  getLookupError: () => string
  setLookupError: (message: string) => void
  /** Asks the server whether the name is free; undefined when it could not be asked. Should raise no toast. */
  lookup: (username: string) => Promise<UsernameAvailability | undefined>
  /** No cleaning and no lookup: an edit page, where the name is only shown. */
  disabled?: boolean
}

/**
 * How a new account's username box behaves, in the player and the agent create forms alike (owner, 2026-11-18):
 *
 * - only small letters and digits get in. A key that would put anything else there (a space, an underscore) does
 *   nothing; a capital goes in small, where the caret is; a paste or a drop is cleaned and goes in where the caret
 *   is. Text is put in with setRangeText and then handed to the form already clean, so React has nothing to rewrite
 *   and the caret stays put (a rewrite moves it to the end);
 * - the name is looked up when the box is left, so one that is already taken says so right there, before the rest
 *   of the form is filled. Typing something new drops the old answer. The lookup is a courtesy: when it cannot be
 *   made nothing is shown, and the server's own check on Create still stands.
 *
 * Spread `inputProps` on the kit TextField after the form's own binding.
 */
export function useUsernameBox(options: UsernameBoxOptions) {
  const latest = useRef(options)
  latest.current = options
  const [checking, setChecking] = useState(false)
  // Counts the lookups and the edits: an answer is used only if nothing was typed or asked since its question.
  const turn = useRef(0)
  useEffect(() => () => { turn.current += 1 }, [])

  function onChange(raw: string) {
    const { field, getUsername, getLookupError, setLookupError, disabled } = latest.current
    if (disabled) return
    const next = cleanUsername(raw)
    // Nothing new got in (a refused character from a phone keyboard, cleaned away): the box goes back to the name
    // and the last answer about it still stands.
    if (next === getUsername()) return
    turn.current += 1
    setChecking(false)
    if (getLookupError()) setLookupError('')
    field.onChange(next)
  }
  /** Puts clean text where the caret is, as typing would, and hands the form the result. */
  function insertAtCaret(input: HTMLInputElement, text: string) {
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? start
    input.setRangeText(text, start, end, 'end')
    onChange(input.value)
  }
  async function leave() {
    const { field, getUsername, lookup, disabled } = latest.current
    field.onBlur()
    if (disabled) return
    const username = getUsername()
    // Too short to be anyone's: the form's own message covers it.
    if (username.length < USERNAME_MIN) return
    const asked = ++turn.current
    setChecking(true)
    try {
      const availability = await lookup(username)
      if (asked !== turn.current) return
      latest.current.setLookupError(availability && !availability.available ? availability.message || 'This username is already taken' : '')
    } catch {
      if (asked === turn.current) latest.current.setLookupError('')
    } finally {
      if (asked === turn.current) setChecking(false)
    }
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (latest.current.disabled || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return
    if (/[a-z0-9]/.test(event.key)) return
    event.preventDefault()
    if (/[A-Z]/.test(event.key)) insertAtCaret(event.currentTarget, event.key.toLowerCase())
  }
  // A phone's keyboard sends no usable key, so a single typed character is refused here too. More than one (a paste
  // in some browsers, a drop, a word from the keyboard's suggestions) is let through and cleaned by onChange:
  // refusing it refused the whole paste.
  function onBeforeInput(event: FormEvent<HTMLInputElement>) {
    const typed = (event as unknown as { data?: string | null }).data
    if (typed && typed.length === 1 && /[^a-zA-Z0-9]/.test(typed)) event.preventDefault()
  }
  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    if (latest.current.disabled) return
    event.preventDefault()
    const cleaned = cleanUsername(event.clipboardData?.getData('text') ?? '')
    if (cleaned) insertAtCaret(event.currentTarget, cleaned)
  }

  return {
    /** A lookup is on its way. */
    checking,
    inputProps: {
      onChange, onBlur: () => void leave(), onKeyDown, onBeforeInput, onPaste,
      maxLength: USERNAME_MAX, autoComplete: 'off', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false,
    } as const,
  }
}
