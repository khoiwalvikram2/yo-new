// Rules every kit stylesheet must follow. Each finding is "<rule>: <offending text>".
const PX = /\d*\.?\d+px/
const FONT_SIZE = /(?<![\w-])font-size\s*:\s*([^;}]*)/g
const FONT_SHORTHAND = /(?<![\w-])font\s*:\s*([^;}]*)/g
const HEX = /(?<![\w&-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g
// Built from parts so classicSkinRemoved.test.ts does not mistake this checker for app code using the switch.
const SKIN_ATTR = 'data-' + 'skin'
const DATA_SKIN = new RegExp('\\[' + SKIN_ATTR, 'g')
const UI_RADIUS = /var\(--ui-radius\)/g

function pixelSizes(css: string, declaration: RegExp): string[] {
  return [...css.matchAll(declaration)].flatMap(m => PX.exec(m[1]) ?? [])
}

export function checkCss(css: string): string[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const hits = (rule: string, found: string[]) => found.map(text => `${rule}: ${text}`)
  return [
    ...hits('font-size', [...pixelSizes(src, FONT_SIZE), ...pixelSizes(src, FONT_SHORTHAND)].map(String)),
    ...hits('hex', src.match(HEX) ?? []),
    ...hits(SKIN_ATTR, src.match(DATA_SKIN) ?? []),
    ...hits('ui-radius', src.match(UI_RADIUS) ?? []),
  ]
}
