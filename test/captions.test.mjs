import test from 'node:test'
import assert from 'node:assert/strict'
import { Marp } from '@marp-team/marp-core'
import layout from '../engine/layout.mjs'
import { normalizeEditPatch, captionAnchors, backgroundCSS } from '../engine/edit-options.mjs'
import { patchSource, patchBatch, insertText, deleteObject, captionsOf, scanEditable, changeSlide } from '../editor/source-store.mjs'

const deck = (body, more = '') => `---\nmarp: true\ntheme: nju-unofficial-v2\n---\n# One\n\n${body}\n${more}\n---\n# Two\n\n::: figure id=other position=absolute dx=10 dy=10 width=200\n![](x.svg)\n:::\n`
const figure = '::: figure id=photo position=absolute dx=100 dy=120 width=400\n![Harbor](x.svg)\n:::\n'
const caption = (id, options = '') => `::: caption id=${id} caption_for=photo${options ? ' ' + options : ''}\nText ${id}\n:::\n`
const optionMap = (source, id) => Object.fromEntries(scanEditable(source).find(object => object.id === id).options.map(({ key, value }) => [key, value]))

function render(source) {
  const diagnostics = []
  const marp = new Marp({ html: true, inlineSVG: true }).use(layout, { onDiagnostic: d => diagnostics.push(d) })
  return { ...marp.render(source), diagnostics }
}

test('caption options are typed and limited to text objects', () => {
  assert.equal(captionAnchors.length, 15)
  assert.deepEqual(normalizeEditPatch({ caption_for: 'photo', anchor: 'embed-bottom-right', caption_width: 'hug', caption_inset: 12 }, 'caption'),
    { caption_for: 'photo', anchor: 'embed-bottom-right', caption_width: 'hug', caption_inset: 12 })
  for (const bad of [{ anchor: 'inside' }, { caption_width: 'wide' }, { caption_inset: 201 }, { caption_for: 'bad id' }, { caption_bg: '#000000' }])
    assert.throws(() => normalizeEditPatch(bad, 'box'))
  assert.throws(() => normalizeEditPatch({ caption_for: 'photo' }, 'figure'))
  assert.throws(() => normalizeEditPatch({ anchor: 'below-left' }, 'shape'))
})

test('any text box takes a background colour and opacity', () => {
  assert.deepEqual(normalizeEditPatch({ background: '#000', background_opacity: 60 }, 'box'), { background: '#000000', background_opacity: 60 })
  assert.deepEqual(normalizeEditPatch({ background: 'none' }, 'ref'), { background: 'none' })
  for (const bad of [{ background_opacity: 101 }, { background: 'red;x' }]) assert.throws(() => normalizeEditPatch(bad, 'box'))
  assert.throws(() => normalizeEditPatch({ background: '#000000' }, 'shape'))
  assert.equal(backgroundCSS('#102030', 50), 'rgba(16,32,48,0.5)')
  assert.equal(backgroundCSS('#102030'), '#102030')
  assert.equal(backgroundCSS('#102030', 0), '')
  assert.equal(backgroundCSS('none', 50), '')
  const { html } = render('::: box id=plain background=#ffcc00 background_opacity=25\nNote\n:::\n::: box id=solid background=#ffcc00\nSolid\n:::')
  assert.match(html.match(/<[^>]*data-edit-id="plain"[^>]*>/)[0], /background-color:rgba\(255,204,0,0.25\)/)
  assert.match(html.match(/<[^>]*data-edit-id="solid"[^>]*>/)[0], /background-color:#ffcc00/)
})

test('links must target an image on the same slide with a free anchor', () => {
  const source = deck(figure + caption('a') + '::: box id=b\nLoose\n:::\n')
  assert.deepEqual(captionsOf(source, 'photo').map(({ id, anchor }) => [id, anchor]), [['a', 'below-center']])
  assert.throws(() => patchSource(source, 'b', { caption_for: 'photo' }), /already|position|anchor/i)
  const linked = patchSource(source, 'b', { caption_for: 'photo', anchor: 'above-left' })
  assert.deepEqual(captionsOf(linked, 'photo').map(item => item.anchor).sort(), ['above-left', 'below-center'])
  assert.throws(() => patchSource(source, 'b', { caption_for: 'other' }))
  assert.throws(() => patchSource(source, 'b', { caption_for: 'missing' }))
  assert.throws(() => patchSource(source, 'b', { caption_for: 'b' }))
  assert.match(patchSource(linked, 'b', { caption_for: null, anchor: null }), /::: box id=b\n/)
})

test('a batch can swap two caption anchors', () => {
  const source = deck(figure + caption('a', 'anchor=above-center') + caption('c', 'anchor=below-center'))
  assert.throws(() => patchSource(source, 'a', { anchor: 'below-center' }))
  const swapped = patchBatch(source, [{ id: 'a', patch: { anchor: 'below-center' } }, { id: 'c', patch: { anchor: 'above-center' } }])
  assert.equal(optionMap(swapped, 'a').anchor, 'below-center')
  assert.equal(optionMap(swapped, 'c').anchor, 'above-center')
  assert.throws(() => patchBatch(source, [{ id: 'a', patch: { anchor: 'below-center' } }]))
})

test('inserting a caption links it at a free anchor', () => {
  const source = deck(figure)
  const inserted = insertText(source, 1, 'New caption', { id: 'cap', captionFor: 'photo', anchor: 'embed-bottom-left' }).source
  assert.deepEqual(optionMap(inserted, 'cap'), { id: 'cap', caption_for: 'photo', anchor: 'embed-bottom-left', caption_width: 'hug' })
  assert.equal(scanEditable(inserted).find(object => object.id === 'cap').kind, 'caption')
  assert.throws(() => insertText(inserted, 1, 'Again', { id: 'cap2', captionFor: 'photo', anchor: 'embed-bottom-left' }))
  assert.throws(() => insertText(source, 2, 'Wrong slide', { id: 'cap3', captionFor: 'photo' }))
})

test('deleting a captioned image needs a choice: delete them too or keep them free', () => {
  const source = deck(figure + caption('a') + caption('c', 'anchor=embed-top-left background=#000000 background_opacity=40'))
  assert.throws(() => deleteObject(source, 'photo'), error => error.code === 'CAPTIONS')
  const removed = deleteObject(source, 'photo', { captions: 'delete' })
  assert.deepEqual(scanEditable(removed).filter(object => object.slide === 1).map(object => object.id), [])
  const kept = deleteObject(source, 'photo', { captions: 'keep', positions: { a: { dx: 140, dy: 560, width: 400 } } })
  assert.deepEqual(optionMap(kept, 'a'), { id: 'a', position: 'absolute', dx: '140', dy: '560', width: '400' })
  const loose = optionMap(kept, 'c')
  assert.equal(loose.caption_for, undefined)
  assert.equal(loose.background, '#000000', 'Unlinking keeps the text box background')
  assert.equal(loose.position, 'absolute')
  assert.ok(!scanEditable(kept).some(object => object.id === 'photo'))
  assert.equal(deleteObject(deck(figure), 'photo'), deck(''))
})

test('duplicating a slide relinks captions to the copied image', () => {
  const source = deck(figure + caption('a'))
  const duplicated = changeSlide(source, 'duplicate', 1).source
  const copies = scanEditable(duplicated).filter(object => object.slide === 2)
  const image = copies.find(object => object.kind === 'figure'), copy = copies.find(object => object.kind === 'caption')
  assert.notEqual(image.id, 'photo')
  assert.equal(optionMap(duplicated, copy.id).caption_for, image.id)
})

test('captions render inside the image group with their anchor geometry', () => {
  const source = deck(figure.replace('width=400', 'width=400 rotate=30') + caption('a') + caption('c', 'anchor=embed-bottom-right background=#000000 background_opacity=50'))
  const { html, diagnostics } = render(source)
  assert.deepEqual(diagnostics.filter(d => d.code.startsWith('caption')), [])
  const group = html.match(/<figure class="caption-group[^"]*"[^>]*>/)[0]
  assert.match(group, /data-edit-id="photo"/)
  assert.match(group, /rotate\(30deg\)/)
  assert.match(group, /aria-describedby="figcap-c"/)
  assert.match(html, /id="figcap-c"/)
  assert.match(html, /<figcaption class="caption-anchor"[^>]*>[\s\S]*?data-edit-id="a"[^>]*data-caption-for="photo"[^>]*data-anchor="below-center"/)
  assert.match(html, /<div class="caption-anchor"[^>]*>[\s\S]*?data-edit-id="c"/)
  assert.match(html, /rotate\(-30deg\)/)
  assert.match(html, /background-color:rgba\(0,0,0,0.5\)/)
  const captionTag = html.match(/<[^>]*data-edit-id="a"[^>]*>/)[0]
  assert.doesNotMatch(captionTag, /translate\(|z-index|position:absolute/)
})

test('caption_rotate turns outside captions with the image or keeps embedded text upright', () => {
  assert.deepEqual(normalizeEditPatch({ caption_rotate: true }, 'caption'), { caption_rotate: true })
  assert.deepEqual(normalizeEditPatch({ caption_rotate: false }, 'caption'), { caption_rotate: false })
  assert.throws(() => normalizeEditPatch({ caption_rotate: true }, 'shape'))
  const anchorStyle = (html, id) => html.match(new RegExp(`class="caption-anchor"[^>]*style="([^"]*)"[^>]*>(?:(?!caption-anchor)[\\s\\S])*?data-edit-id="${id}"`))[1]
  const rotated = figure.replace('width=400', 'width=400 rotate=30')
  const defaults = render(deck(rotated + caption('a') + caption('c', 'anchor=embed-bottom-right'))).html
  assert.match(anchorStyle(defaults, 'a'), /rotate\(-30deg\)/)
  assert.doesNotMatch(anchorStyle(defaults, 'c'), /rotate\(/)
  const flipped = render(deck(rotated + caption('a', 'caption_rotate=true') + caption('c', 'anchor=embed-bottom-right caption_rotate=false'))).html
  const outside = anchorStyle(flipped, 'a'), embedded = anchorStyle(flipped, 'c')
  assert.doesNotMatch(outside, /rotate\(/, 'A turning outside caption stays in the image axes')
  assert.match(outside, /translate\(0px,calc\([\d.]+cqw \+ 8px\)\)/)
  assert.match(embedded, /translate\(calc\(50cqw - 8px\),calc\([\d.]+cqw - 8px\)\) rotate\(-30deg\) translate\(-100%,-100%\)/)
  assert.equal(optionMap(patchSource(deck(rotated + caption('a')), 'a', { caption_rotate: true }), 'a').caption_rotate, 'true')
})

test('a caption keeps its own height only at a fixed width', () => {
  const tag = (html, id) => html.match(new RegExp(`<[^>]*data-edit-id="${id}"[^>]*>`))[0]
  const { html } = render(deck(figure + caption('a', 'caption_width=hug width=135 height=44') + caption('c', 'anchor=embed-top-left caption_width=fixed width=135 height=44')))
  assert.doesNotMatch(tag(html, 'a'), /height:44px/)
  assert.match(tag(html, 'c'), /height:44px/)
})

test('panel figures keep the caption track for below-center captions', () => {
  const source = deck(':::: panel id=p\n::: figure id=photo\n![](x.svg)\n:::\n' + caption('a') + '::::\n')
  const { html } = render(source)
  assert.match(html, /class="panel-caption"[^>]*>[\s\S]*data-edit-id="a"/)
  assert.doesNotMatch(html, /caption-group/)
})

test('bad links render as plain text with a warning', () => {
  const { html, diagnostics } = render(deck(figure + '::: caption id=x caption_for=other\nStray\n:::\n' + caption('a') + caption('b') + caption('late', 'anchor=above-left stage=1')))
  const codes = diagnostics.map(d => d.code)
  assert.ok(codes.includes('caption-target'))
  assert.ok(codes.includes('caption-anchor'))
  assert.ok(!codes.includes('caption-stage'))
  assert.match(html, /data-edit-id="x"/)
  assert.match(html, /data-edit-id="b"/)
  const early = render(deck(figure.replace('width=400', 'width=400 stage=2') + caption('early', 'stage=1')))
  assert.ok(early.diagnostics.some(d => d.code === 'caption-stage'))
})
