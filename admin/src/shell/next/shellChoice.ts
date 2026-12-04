export type ShellChoice = 'next' | 'classic'

export const SHELL_CHOICE_KEY = 'gw.admin.shell'

type ChoiceStorage = Pick<Storage, 'getItem' | 'setItem'>

const isChoice = (value: unknown): value is ShellChoice => value === 'next' || value === 'classic'

/**
 * Which shell to draw: the new one by default; `?shell=classic` brings the old one back and is remembered,
 * `?shell=next` returns. Storage failures (private mode) only lose the memory, never the choice in the URL.
 */
export function resolveShellChoice(search: string, storage: ChoiceStorage): ShellChoice {
  const asked = new URLSearchParams(search).get('shell')
  if (isChoice(asked)) {
    try {
      storage.setItem(SHELL_CHOICE_KEY, asked)
    } catch {
      // nothing to remember it in
    }
    return asked
  }
  try {
    const kept = storage.getItem(SHELL_CHOICE_KEY)
    return isChoice(kept) ? kept : 'next'
  } catch {
    return 'next'
  }
}
