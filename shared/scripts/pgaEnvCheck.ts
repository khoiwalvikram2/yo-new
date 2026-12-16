/**
 * After the PGA account changes (staging to production, a rotated key): do the two .env files that
 * carry PGA_* hold the account that was meant, and is the running user-backend really using it?
 *
 * Usage (from shared/):
 *   npm run pga:env-check                                          the two files agree, nothing is missing
 *   npm run pga:env-check -- --base <url> --site <siteId> --key <keyId>
 *                                                                  ... and they hold exactly this account
 *   npm run pga:env-check -- --app asia-user-api                   ... and that pm2 app runs on the file's
 *                                                                  values (Linux servers only)
 *
 * Reads shared/.env and ../user-backend/.env straight from disk: it does not load them, so what the
 * shell happens to export cannot hide a wrong file. The secret is never printed, only its length.
 * This checks the files and the process. Whether PGA accepts the key is a different question:
 * `npm run seed:pga-casino -- --dry-run` makes one signed call and answers it.
 *
 * Exit code 1 when a line says FAIL.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { checkPgaEnvFiles, parsePgaEnv, pgaEnvShadowed, type PgaEnvLine } from '../src/casino/pgaEnvCheck.js'

const argv = process.argv.slice(2)
function argValue(name: string): string | undefined {
  const eqForm = argv.find((a) => a.startsWith(`--${name}=`))
  if (eqForm) return eqForm.slice(name.length + 3)
  const i = argv.indexOf(`--${name}`)
  if (i < 0) return undefined
  const v = argv[i + 1]
  if (v === undefined || v.startsWith('--')) throw new Error(`--${name} needs a value`)
  return v
}

const FILES = [
  { name: 'shared/.env', path: resolve('.env') },
  { name: 'user-backend/.env', path: resolve('..', 'user-backend', '.env') },
]

function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

/** Is the pm2 app `name` running on the values of user-backend/.env? Linux only (it reads /proc). */
function checkRunningApp(name: string, envPath: string, envText: string | null): PgaEnvLine[] {
  if (!/^[\w.-]+$/.test(name)) return [{ level: 'fail', text: `--app "${name}" is not a pm2 app name` }]
  if (!existsSync('/proc')) return [{ level: 'note', text: `--app ${name}: skipped, this check needs a Linux server` }]
  if (envText == null) return [{ level: 'fail', text: `${name}: user-backend/.env could not be read, so the process cannot be compared with it` }]
  let pid = ''
  try {
    pid = execFileSync('pm2', ['pid', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\s+/).pop() ?? ''
  } catch {
    return [{ level: 'fail', text: `${name}: pm2 did not answer (is pm2 installed for this user?)` }]
  }
  if (!/^[1-9]\d*$/.test(pid)) return [{ level: 'fail', text: `${name} is not running (pm2 gave no process id)` }]

  const lines: PgaEnvLine[] = []
  try {
    const startedWith: Record<string, string> = {}
    for (const item of readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0')) {
      const at = item.indexOf('=')
      if (at > 0 && item.startsWith('PGA_')) startedWith[item.slice(0, at)] = item.slice(at + 1)
    }
    const shadowed = pgaEnvShadowed(parsePgaEnv(envText), startedWith)
    lines.push(shadowed.length === 0
      ? { level: 'ok', text: `${name}: pm2 holds no PGA value that differs from the file` }
      : { level: 'fail', text: `${name}: pm2 started it with another ${shadowed.join(', ')} than the file has, and that one wins over .env. Start the app again from a clean shell.` })

    // The app reads .env once, when it starts: a file edited after that is not in use yet.
    const runningForMs = Number(execFileSync('ps', ['-o', 'etimes=', '-p', pid], { encoding: 'utf8' }).trim()) * 1000
    const startedAt = Date.now() - runningForMs
    const editedAt = statSync(envPath).mtimeMs
    lines.push(Number.isFinite(startedAt) && startedAt > editedAt
      ? { level: 'ok', text: `${name} was restarted after user-backend/.env was last saved` }
      : { level: 'fail', text: `${name} started before user-backend/.env was last saved: it still runs on the old values. Restart it.` })
  } catch (err) {
    lines.push({ level: 'fail', text: `${name}: the running process could not be inspected (${err instanceof Error ? err.message : String(err)})` })
  }
  return lines
}

function main(): number {
  const expected = { baseUrl: argValue('base'), siteId: argValue('site'), keyId: argValue('key') }
  const app = argValue('app')
  const files = FILES.map((f) => ({ name: f.name, text: readOrNull(f.path) }))
  const lines = checkPgaEnvFiles(files, expected)
  if (app !== undefined) lines.push(...checkRunningApp(app, FILES[1]!.path, files[1]!.text))

  const tag = { ok: 'OK   ', fail: 'FAIL ', note: 'NOTE ' } as const
  for (const line of lines) console.log(`${tag[line.level]} ${line.text}`)
  const failed = lines.filter((l) => l.level === 'fail').length
  console.log(failed === 0 ? '\nRESULT: all checks passed' : `\nRESULT: ${failed} check(s) FAILED`)
  return failed === 0 ? 0 : 1
}

try {
  process.exitCode = main()
} catch (err) {
  console.error('pga:env-check failed:', err instanceof Error ? err.message : String(err))
  process.exitCode = 1
}
