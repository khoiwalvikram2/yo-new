import sharp from 'sharp'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve('public/nova')
const logoDir = path.join(root, 'png-logo-options')
const faviconDir = path.join(root, 'png-favicon-options')
await mkdir(logoDir, { recursive: true })
await mkdir(faviconDir, { recursive: true })

const styles = [
  { name: '01-classic-gold', top: '#fffaf0', bottom: '#e1a400', accent: '#e1a400', topFont: 'Arial,sans-serif', bottomFont: 'Arial,sans-serif', weight: 900, letter: 1, effect: '<path d="M210 224h300" stroke="#e1a400" stroke-width="9" stroke-linecap="round"/>' },
  { name: '02-speed-strike', top: '#ffffff', bottom: '#ffc229', accent: '#ffc229', topFont: 'Arial,sans-serif', bottomFont: 'Arial,sans-serif', weight: 900, letter: 0, italic: true, effect: '<path d="M70 235h180M100 250h115M500 235h150M535 250h115" stroke="#ffc229" stroke-width="7" stroke-linecap="round"/>' },
  { name: '03-premium-athletic', top: '#e8edf3', bottom: '#d6aa52', accent: '#d6aa52', topFont: 'Georgia,serif', bottomFont: 'Georgia,serif', weight: 800, letter: 2, effect: '<path d="M230 219h260" stroke="#d6aa52" stroke-width="2"/><circle cx="218" cy="219" r="4" fill="#d6aa52"/><circle cx="502" cy="219" r="4" fill="#d6aa52"/>' },
  { name: '04-scoreboard-bold', top: '#ffffff', bottom: '#f3b51b', accent: '#f3b51b', topFont: 'Arial,sans-serif', bottomFont: 'Arial,sans-serif', weight: 900, letter: 4, effect: '<path d="M185 232h350" stroke="#f3b51b" stroke-width="5" stroke-dasharray="8 12"/>' },
  { name: '05-gold-flare', top: '#fff9e9', bottom: '#f6bd32', accent: '#f6bd32', topFont: 'Arial,sans-serif', bottomFont: 'Arial,sans-serif', weight: 900, letter: 1, effect: '<path d="M250 248h210" stroke="#f6bd32" stroke-width="9" stroke-linecap="round"/><path d="M290 264h130" stroke="#fff0c2" stroke-width="3" stroke-linecap="round"/>' },
  { name: '06-modern-arena', top: '#f0f3f6', bottom: '#dca51a', accent: '#dca51a', topFont: 'Trebuchet MS,Arial,sans-serif', bottomFont: 'Trebuchet MS,Arial,sans-serif', weight: 900, letter: 1, effect: '<rect x="155" y="204" width="10" height="52" rx="5" fill="#dca51a"/>' },
  { name: '07-outline-champion', top: 'none', bottom: '#ffffff', accent: '#e2aa22', topFont: 'Arial,sans-serif', bottomFont: 'Arial,sans-serif', weight: 900, letter: 2, stroke: '#e2aa22', effect: '<path d="M192 258h336" stroke="#e2aa22" stroke-width="4"/>' },
  { name: '08-gold-gradient', top: '#ffffff', bottom: 'url(#gold)', accent: '#ffca43', topFont: 'Arial,sans-serif', bottomFont: 'Arial,sans-serif', weight: 900, letter: 1, effect: '<path d="M180 253l24-14M516 239l24 14" stroke="#ffca43" stroke-width="6" stroke-linecap="round"/>' },
  { name: '09-corner-flags', top: '#f8f8f8', bottom: '#e6ad19', accent: '#e6ad19', topFont: 'Arial,sans-serif', bottomFont: 'Arial,sans-serif', weight: 900, letter: 0, italic: true, effect: '<path d="M165 202h28v7h-21v8h14v7h-21zM527 247h21v7h-14v8h21v7h-28z" fill="#e6ad19"/>' },
  { name: '10-bold-club', top: '#e4aa1d', bottom: '#ffffff', accent: '#e4aa1d', topFont: 'Arial,sans-serif', bottomFont: 'Arial,sans-serif', weight: 900, letter: 2, effect: '<path d="M195 259h330" stroke="#e4aa1d" stroke-width="8" stroke-linecap="square"/><path d="M195 272h122" stroke="#e4aa1d" stroke-width="3"/>' },
]

const width = 720
const height = 280
const escapeAttr = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
const logos = []
for (const style of styles) {
  const top = style.top === 'none'
    ? `<text x="360" y="116" text-anchor="middle" font-family="${style.topFont}" font-size="76" font-weight="${style.weight}" letter-spacing="${style.letter}" fill="none" stroke="${style.stroke}" stroke-width="2.5" paint-order="stroke">ASIA</text>`
    : `<text x="360" y="116" text-anchor="middle" font-family="${style.topFont}" font-size="76" font-weight="${style.weight}" letter-spacing="${style.letter}" fill="${style.top}" ${style.italic ? 'font-style="italic"' : ''}>ASIA</text>`
  const bottomName = 'SPORT'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#b67a00"/><stop offset=".45" stop-color="#ffd65a"/><stop offset="1" stop-color="#d19000"/></linearGradient></defs>${top}<text x="360" y="211" text-anchor="middle" font-family="${style.bottomFont}" font-size="74" font-weight="${style.weight}" letter-spacing="${style.letter}" fill="${style.bottom}" ${style.italic ? 'font-style="italic"' : ''}>${bottomName}<tspan font-size="60" fill="${style.name === '10-bold-club' ? '#e4aa1d' : '#fffaf0'}" font-style="italic" letter-spacing="-2">247</tspan></text>${style.effect}</svg>`
  const output = path.join(logoDir, `${style.name}.png`)
  await sharp(Buffer.from(svg)).png().toFile(output)
  logos.push({ input: output, left: (logos.length % 2) * 740, top: Math.floor(logos.length / 2) * 300 })
  await writeFile(path.join(logoDir, `${style.name}.svg`), svg, 'utf8')
}

const faviconSvgs = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="22" fill="#141414"/><text x="64" y="57" text-anchor="middle" font-family="Arial,sans-serif" font-size="43" font-weight="900" fill="#fff">AS</text><text x="64" y="99" text-anchor="middle" font-family="Arial,sans-serif" font-size="35" font-weight="900" fill="#e1a400">247</text><path d="M29 67h70" stroke="#e1a400" stroke-width="4" stroke-linecap="round"/></svg>`,
  `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="22" fill="#141414"/><text x="64" y="55" text-anchor="middle" font-family="Arial,sans-serif" font-size="35" font-weight="900" font-style="italic" fill="#e1a400">ASIA</text><text x="64" y="96" text-anchor="middle" font-family="Arial,sans-serif" font-size="32" font-weight="900" fill="#fff">247</text><path d="M21 65h86" stroke="#e1a400" stroke-width="3"/></svg>`,
]
for (let i = 0; i < faviconSvgs.length; i++) {
  const svg = faviconSvgs[i]
  const num = String(i + 1).padStart(2, '0')
  await writeFile(path.join(faviconDir, `favicon-${num}.svg`), svg, 'utf8')
  await sharp(Buffer.from(svg)).resize(64, 64).png().toFile(path.join(faviconDir, `favicon-${num}.png`))
}

await sharp({ create: { width: 1480, height: 1500, channels: 4, background: '#202020' } })
  .composite(logos.map(logo => ({ ...logo, left: logo.left + 10, top: logo.top + 10 })))
  .png().toFile(path.join(logoDir, 'preview-contact-sheet.png'))

console.log(`Created ${styles.length} bold logo PNGs and ${faviconSvgs.length} PNG favicons.`)
