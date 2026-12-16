import { parse } from 'dotenv'
import { pgaLogShort } from './pgaLog.js'

/**
 * Checks behind `npm run pga:env-check` (scripts/pgaEnvCheck.ts): after the PGA account changes (a
 * move from staging to production, a rotated key), do the `.env` files that carry PGA_* agree, and
 * do they hold the account that was meant?
 *
 * Two processes read these values from two files: user-backend (launches and wallet callbacks) from
 * user-backend/.env, the shared scripts (catalogue seed, reconcile, pga:player) from shared/.env.
 * A file that was missed leaves one of them signing with the old key, and PGA answers
 * INVALID_SIGNATURE with nothing in the answer that says which side is wrong.
 *
 * Nothing here prints the secret: only its length. The key id and site id are shortened.
 */

export const PGA_ENV_KEYS = ['PGA_API_BASE_URL', 'PGA_SITE_ID', 'PGA_API_KEY', 'PGA_API_SECRET'] as const
export type PgaEnvKey = (typeof PGA_ENV_KEYS)[number]

export type PgaEnvExpectation = { baseUrl?: string; siteId?: string; keyId?: string }
export type PgaEnvLine = { level: 'ok' | 'fail' | 'note'; text: string }
export type PgaEnvFile = { name: string; text: string | null }

const stripSlash = (value: string) => value.replace(/\/+$/, '')

/** The four PGA values of one .env text, read the way dotenv reads them (quotes removed), trimmed. */
export function parsePgaEnv(text: string): Record<string, string> {
  const all = parse(text)
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(all)) if (key.startsWith('PGA_')) out[key] = value.trim()
  if (out.PGA_API_BASE_URL) out.PGA_API_BASE_URL = stripSlash(out.PGA_API_BASE_URL)
  return out
}

/** How many lines of the file assign `key` (dotenv keeps the last one, which hides an old line above it). */
function assignments(text: string, key: string): number {
  return text.split(/\r?\n/).filter((line) => {
    const at = line.indexOf('=')
    return at > 0 && line.slice(0, at).replace(/^\s*(export\s+)?/, '').trim() === key
  }).length
}

/** A value as it may be printed: the base URL whole (it is public), the ids shortened. */
function shown(key: PgaEnvKey, value: string): string {
  return key === 'PGA_API_BASE_URL' && /^https?:\/\//i.test(value) ? value : pgaLogShort(value) ?? ''
}

export function checkPgaEnvFiles(files: PgaEnvFile[], expected: PgaEnvExpectation = {}): PgaEnvLine[] {
  const lines: PgaEnvLine[] = []
  const want: Partial<Record<PgaEnvKey, string>> = {
    PGA_API_BASE_URL: expected.baseUrl ? stripSlash(expected.baseUrl.trim()) : undefined,
    PGA_SITE_ID: expected.siteId?.trim() || undefined,
    PGA_API_KEY: expected.keyId?.trim() || undefined,
  }
  const read: Array<{ name: string; env: Record<string, string> }> = []

  for (const file of files) {
    if (file.text == null) {
      lines.push({ level: 'fail', text: `${file.name}: the file could not be read` })
      continue
    }
    const env = parsePgaEnv(file.text)
    read.push({ name: file.name, env })

    for (const key of ['PGA_API_BASE_URL', 'PGA_SITE_ID', 'PGA_API_KEY'] as const) {
      const got = env[key] ?? ''
      if (!got) lines.push({ level: 'fail', text: `${file.name} ${key} is missing` })
      else if (want[key] === undefined) lines.push({ level: 'ok', text: `${file.name} ${key} = ${shown(key, got)}` })
      else if (got === want[key]) lines.push({ level: 'ok', text: `${file.name} ${key} is the expected one` })
      else lines.push({ level: 'fail', text: `${file.name} ${key} is ${shown(key, got)}, expected ${shown(key, want[key]!)}` })
    }

    const secret = env.PGA_API_SECRET ?? ''
    if (!secret) lines.push({ level: 'fail', text: `${file.name} PGA_API_SECRET is missing` })
    else if (secret === env.PGA_API_KEY) lines.push({ level: 'fail', text: `${file.name} PGA_API_SECRET holds the key id, not the secret` })
    else if (secret.length < 16) lines.push({ level: 'fail', text: `${file.name} PGA_API_SECRET is only ${secret.length} characters: it looks cut off` })
    else lines.push({ level: 'ok', text: `${file.name} PGA_API_SECRET is set (${secret.length} characters)` })

    for (const key of PGA_ENV_KEYS) {
      const count = assignments(file.text, key)
      if (count > 1) lines.push({ level: 'fail', text: `${file.name} ${key} is written ${count} times: keep one line (an old value above the new one is easy to miss)` })
    }
    if ((env.PGA_TEST_PLAYERS ?? '').toLowerCase() === 'true') {
      lines.push({ level: 'note', text: `${file.name} PGA_TEST_PLAYERS=true: every new player is marked a test player for life. Staging only; remove the line on production.` })
    }
  }

  const [first, ...rest] = read
  if (first && rest.length > 0) {
    for (const other of rest) {
      const differing = PGA_ENV_KEYS.filter((key) => (first.env[key] ?? '') !== (other.env[key] ?? ''))
      if (differing.length === 0) lines.push({ level: 'ok', text: `${first.name} and ${other.name} hold the same PGA account` })
      else lines.push({ level: 'fail', text: `${first.name} and ${other.name} differ in ${differing.join(', ')}` })
    }
  }
  return lines
}

/**
 * The PGA values a running process was started with that differ from its .env file. `dotenv` never
 * overrides a variable that is already set, so a value the process manager captured (pm2 keeps the
 * environment of the shell that first started the app) silently beats the file on every restart.
 */
export function pgaEnvShadowed(fileEnv: Record<string, string>, startedWith: Record<string, string | undefined>): PgaEnvKey[] {
  return PGA_ENV_KEYS.filter((key) => {
    const held = startedWith[key]
    if (held === undefined) return false
    const value = key === 'PGA_API_BASE_URL' ? stripSlash(held.trim()) : held.trim()
    return value !== (fileEnv[key] ?? '')
  })
}
