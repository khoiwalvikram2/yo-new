import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FormEvent, KeyboardEvent } from "react";
import { USERNAME_MAX, USERNAME_MIN, cleanUsername } from "../lib/usernameRules";

export interface UsernameAvailability { available: boolean; message?: string | null }

/**
 * How the signup form's username box behaves (owner, 2026-11-19), as the admin's create forms do:
 *
 * - only small letters and digits get in. A key that would put anything else there (a space, an underscore) does
 *   nothing; a capital goes in small, where the caret is; a paste is cleaned and goes in where the caret is. Text is
 *   put in with setRangeText and handed over already clean, so React has nothing to rewrite and the caret stays put;
 * - the name is looked up when the box is left, so one that is taken says so right there. Typing something new
 *   drops the old answer. The lookup is a courtesy: when it cannot be made nothing is shown, and the server checks
 *   again when the account is created.
 */
export function useUsernameBox(options: {
  value: string;
  setValue: (value: string) => void;
  /** Asks the server whether the name is free; undefined when it could not be asked. */
  lookup: (username: string) => Promise<UsernameAvailability | undefined>;
  /** Fixed for now (a code was sent, a request is on its way): nothing is cleaned or asked. */
  readOnly?: boolean;
}) {
  const latest = useRef(options);
  latest.current = options;
  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState("");
  // Counts the lookups and the edits: an answer is used only if nothing was typed or asked since its question.
  const turn = useRef(0);
  useEffect(() => () => { turn.current += 1; }, []);

  function take(raw: string) {
    const { value, setValue, readOnly } = latest.current;
    if (readOnly) return;
    const next = cleanUsername(raw);
    // Nothing new got in (a refused character from a phone keyboard): the last answer about the name still stands.
    if (next === value) return;
    turn.current += 1;
    setChecking(false);
    setLookupError("");
    latest.current.value = next;
    setValue(next);
  }
  function insertAtCaret(input: HTMLInputElement, text: string) {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.setRangeText(text, start, end, "end");
    take(input.value);
  }
  async function leave() {
    const { value, lookup, readOnly } = latest.current;
    if (readOnly || value.length < USERNAME_MIN) return;
    const asked = ++turn.current;
    setChecking(true);
    try {
      const availability = await lookup(value);
      if (asked !== turn.current) return;
      setLookupError(availability && !availability.available ? availability.message || "This username is already taken" : "");
    } catch {
      if (asked === turn.current) setLookupError("");
    } finally {
      if (asked === turn.current) setChecking(false);
    }
  }

  return {
    checking,
    /** What the server said about the name when the box was last left ("" when it is free or was not asked). */
    lookupError,
    /** Forget the last answer (the form was closed). */
    reset: () => { turn.current += 1; setChecking(false); setLookupError(""); },
    inputProps: {
      onChange: (event: ChangeEvent<HTMLInputElement>) => take(event.target.value),
      onBlur: () => { void leave(); },
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        if (latest.current.readOnly || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
        if (/[a-z0-9]/.test(event.key)) return;
        event.preventDefault();
        if (/[A-Z]/.test(event.key)) insertAtCaret(event.currentTarget, event.key.toLowerCase());
      },
      // A phone's keyboard sends no usable key, so a single typed character is refused here too. More than one (a
      // paste in some browsers, a word from the keyboard's suggestions) is let through and cleaned by onChange.
      onBeforeInput: (event: FormEvent<HTMLInputElement>) => {
        const typed = (event as unknown as { data?: string | null }).data;
        if (typed && typed.length === 1 && /[^a-zA-Z0-9]/.test(typed)) event.preventDefault();
      },
      onPaste: (event: ClipboardEvent<HTMLInputElement>) => {
        if (latest.current.readOnly) return;
        event.preventDefault();
        const cleaned = cleanUsername(event.clipboardData?.getData("text") ?? "");
        if (cleaned) insertAtCaret(event.currentTarget, cleaned);
      },
      maxLength: USERNAME_MAX,
      autoComplete: "username",
      autoCapitalize: "none",
      autoCorrect: "off",
      spellCheck: false,
    },
  };
}
