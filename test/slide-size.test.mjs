import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSlideSize, deckSlideSize, DEFAULT_SLIDE_SIZE } from '../engine/slide-size.mjs'
import { renderSource } from '../scripts/render.mjs'

const deck = size => `---\nmarp: true\ntheme: marpres\n${size ? `size: ${size}\n` : ''}---\n\n# Slide\n`

test('slide sizes parse presets and physical units', () => {
  assert.deepEqual(parseSlideSize(undefined), DEFAULT_SLIDE_SIZE)
  assert.equal(parseSlideSize('4:3').width, 960)
  assert.deepEqual({ ...parseSlideSize('11x8.5in') }, { name: '11x8.5in', width: 1056, height: 816 })
  assert.deepEqual({ ...parseSlideSize('1100x850') }, { name: '1100x850', width: 1100, height: 850 })
  assert.equal(parseSlideSize('297x210mm').width, 1123)
  assert.throws(() => parseSlideSize('11 x 8.5in'), /Unknown slide size/)
  assert.throws(() => parseSlideSize('0x10'), /between 1 and 10000/)
  assert.equal(deckSlideSize('# No front matter').width, 1280)
})

test('rendering applies the deck size to the slide, viewBox, and print page', async () => {
  const rendered = await renderSource(deck('11x8.5in'))
  assert.deepEqual(rendered.size, { name: '11x8.5in', width: 1056, height: 816 })
  assert.match(rendered.html, /viewBox="0 0 1056 816"/)
  assert.match(rendered.css, /@page \{size:1056px 816px/)
  assert.deepEqual(rendered.diagnostics, [])
})

test('rendering keeps 16:9 by default and reports an unknown size', async () => {
  assert.deepEqual((await renderSource(deck())).size, { name: '16:9', width: 1280, height: 720 })
  const invalid = await renderSource(deck('banana'))
  assert.equal(invalid.size.width, 1280)
  assert.equal(invalid.diagnostics[0].code, 'invalid-size')
})
