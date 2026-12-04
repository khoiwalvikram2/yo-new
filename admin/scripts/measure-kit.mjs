// Opens the kit's device frame in headless Chrome at four widths in both themes and checks the audit it prints.
// Usage: npm run measure:kit -w admin -- <base url>      (the dev server must be running)
// Chrome: CHROME_BIN, else the macOS default.
import { spawnSync } from 'node:child_process'

const base = process.argv[2]
if (!base) {
  console.error('usage: node scripts/measure-kit.mjs <base url>')
  process.exit(2)
}
const chrome = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const WIDTHS = [360, 390, 834, 1512]
const THEMES = ['light', 'dark']
// The phone type scale applies under 640px.
const sizesFor = (width) => (width < 640 ? [13, 14, 16, 17, 30] : [12, 13, 14, 17, 30])
// One run normally takes a few seconds; a Chrome that hangs is stopped so the check still ends.
const RUN_TIMEOUT_MS = 90_000

function readAuditOnce(width, theme) {
  const url = `${base.replace(/\/$/, '')}/kit-frame?w=${width}&theme=${theme}`
  // Chrome often prints the page and then exits non-zero ("Teardown watchdog expired"), so read the output whatever the code.
  const run = spawnSync(
    chrome,
    ['--headless=new', '--window-size=1700,1100', '--virtual-time-budget=15000', '--dump-dom', url],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: RUN_TIMEOUT_MS },
  )
  // A run stopped by the timeout may still have printed the page.
  if (run.error && !run.stdout) throw run.error
  const dom = run.stdout
  const match = dom.match(/<pre id="kit-audit"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match?.[1].trim()) return null
  const json = match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  return JSON.parse(json)
}

// The page sometimes finishes after Chrome's virtual clock has run out, so a missing audit is asked for again.
function readAudit(width, theme) {
  for (let attempt = 1; attempt < 3; attempt++) {
    const audit = readAuditOnce(width, theme)
    if (audit) return audit
  }
  return readAuditOnce(width, theme)
}

function problems(audit, width) {
  if (!audit) return ['no audit in the page']
  const found = []
  if (audit.width !== width) found.push(`width ${audit.width}`)
  if (JSON.stringify(audit.textSizes) !== JSON.stringify(sizesFor(width))) found.push(`text sizes ${JSON.stringify(audit.textSizes)}`)
  if (audit.smallTargets.length) found.push(`small targets: ${audit.smallTargets.join('; ')}`)
  if (audit.sidewaysScroll) found.push('scrolls sideways')
  return found
}

let failed = false
for (const width of WIDTHS) {
  for (const theme of THEMES) {
    let found
    try {
      found = problems(readAudit(width, theme), width)
    } catch (error) {
      found = [`could not run: ${error.message.split('\n')[0]}`]
    }
    if (found.length) failed = true
    console.log(`${String(width).padStart(4)} ${theme.padEnd(5)} ${found.length ? `FAIL ${found.join(' | ')}` : 'ok'}`)
  }
}
process.exit(failed ? 1 : 0)
