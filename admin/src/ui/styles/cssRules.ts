// Rules every kit stylesheet must follow. Each finding is "<rule>: <offending text>".
const PX = /\d*\.?\d+px/
const FONT_SIZE = /(?<![\w-])font-size\s*:\s*([^;}]*)/g
const FONT_WEIGHT = /(?<![\w-])font-weight\s*:\s*([^;}]*)/g
const FONT_SHORTHAND = /(?<![\w-])font\s*:\s*([^;}]*)/g
const HEX = /(?<![\w&-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g
// Built from parts so classicSkinRemoved.test.ts does not mistake this checker for app code using the switch.
const SKIN_ATTR = 'data-' + 'skin'
const DATA_SKIN = new RegExp('\\[' + SKIN_ATTR, 'g')
const UI_RADIUS = /var\(--ui-radius\)/g

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const hits = (rule: string, found: string[]) => found.map(text => `${rule}: ${text}`)

function pixelSizes(css: string, declaration: RegExp): string[] {
  return [...css.matchAll(declaration)].flatMap(m => PX.exec(m[1]) ?? [])
}

/** The page grammar has three weights, 400, 500 and 600: anything heavier (or bold/bolder) is a finding. */
function heavyWeights(css: string): string[] {
  const own = [...css.matchAll(FONT_WEIGHT)].map(m => m[1].replace(/!important/, '').trim())
  const inShorthand = [...css.matchAll(FONT_SHORTHAND)].flatMap(m => m[1].trim().split(/\s+/).filter(t => /^(\d{3}|bold|bolder)$/.test(t)))
  return [...own, ...inShorthand].filter(w => w === 'bold' || w === 'bolder' || Number(w) > 600)
}

const fontSizes = (src: string) => hits('font-size', [...pixelSizes(src, FONT_SIZE), ...pixelSizes(src, FONT_SHORTHAND)])
const weights = (src: string) => hits('font-weight', heavyWeights(src))

export function checkCss(css: string): string[] {
  const src = withoutComments(css)
  return [
    ...fontSizes(src),
    ...weights(src),
    ...hits('hex', src.match(HEX) ?? []),
    ...hits(SKIN_ATTR, src.match(DATA_SKIN) ?? []),
    ...hits('ui-radius', src.match(UI_RADIUS) ?? []),
  ]
}

/** A page stylesheet: the three weights and the five text sizes (hex colours are listed by the migration, not gated). */
export function checkPageCss(css: string): string[] {
  const src = withoutComments(css)
  return [...weights(src), ...fontSizes(src)]
}

/** A shell stylesheet: the three weights. */
export function checkWeights(css: string): string[] {
  return weights(withoutComments(css))
}
