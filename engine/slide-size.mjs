import { yaml } from '@marp-team/marpit/lib/markdown/directives/yaml.js'

export const DEFAULT_SLIDE_SIZE = Object.freeze({ name: '16:9', width: 1280, height: 720 })

const presets = new Map([
  ['16:9', DEFAULT_SLIDE_SIZE],
  ['4:3', Object.freeze({ name: '4:3', width: 960, height: 720 })],
])
// CSS pixels per unit, so a size in inches prints at that physical size.
const units = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 }
const limit = 10000

/** Parse a `size` directive: a preset (`16:9`, `4:3`) or `WIDTHxHEIGHT` with px, in, cm or mm. */
export function parseSlideSize(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_SLIDE_SIZE
  const name = String(value).trim()
  if (presets.has(name)) return presets.get(name)
  const match = name.match(/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(px|in|cm|mm)?$/i)
  if (!match) throw new Error(`Unknown slide size "${name}". Use 16:9, 4:3, or WIDTHxHEIGHT with px, in, cm or mm, such as 11x8.5in.`)
  const scale = units[(match[3] || 'px').toLowerCase()]
  const width = Math.round(Number(match[1]) * scale), height = Math.round(Number(match[2]) * scale)
  if (width < 1 || height < 1 || width > limit || height > limit) throw new Error(`Slide size "${name}" must be between 1 and ${limit} pixels on each side.`)
  return Object.freeze({ name, width, height })
}

/** The slide size the deck's front matter asks for. */
export function deckSlideSize(source) {
  const frontMatter = String(source ?? '').match(/^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]
  if (frontMatter === undefined) return DEFAULT_SLIDE_SIZE
  return parseSlideSize((yaml(frontMatter, false) || {}).size)
}

/** Theme metadata that lets Marp core's `size` directive accept this size. */
export function slideSizeThemeMeta(size) {
  return size.name.includes(' ') ? '' : `\n/* @size ${size.name} ${size.width}px ${size.height}px */\n`
}
