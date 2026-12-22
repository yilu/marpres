import test from 'node:test'
import assert from 'node:assert/strict'
import { Marp } from '@marp-team/marp-core'
import layout from '../engine/layout.mjs'
import { normalizeEditPatch, readEditOptions } from '../engine/edit-options.mjs'
import { fileURLToPath } from 'node:url'
const baseDir = fileURLToPath(new URL('./fixtures/', import.meta.url))
function render(source) {
  const diagnostics = []
  const marp = new Marp({ html: true }).use(layout, { baseDir, onDiagnostic: d => diagnostics.push(d) })
  return { ...marp.render(source), diagnostics }
}

test('border options are figure-only, 0 or more, with a hex colour', () => {
  assert.deepEqual(normalizeEditPatch({ border: 4, border_color: '#FFF' }, 'figure'), { border: 4, border_color: '#ffffff' })
  assert.deepEqual(normalizeEditPatch({ border: 0 }, 'figure'), { border: 0 })
  assert.throws(() => normalizeEditPatch({ border: -1 }, 'figure'), /Invalid border/)
  assert.throws(() => normalizeEditPatch({ border_color: 'white' }, 'figure'), /hex colour/)
  assert.throws(() => normalizeEditPatch({ border: 2 }, 'shape'), /only supported for figures/)
  assert.deepEqual(readEditOptions({ border: '2.5', border_color: '#123456' }, 'figure').options, { border: 2.5, border_color: '#123456' })
})

test('no border keeps the plain figure frame', () => {
  for (const option of ['', ' border=0']) {
    const { html, diagnostics } = render(`# B\n::: figure id=pic width=300${option}\n![](wide.svg)\n:::`)
    assert.deepEqual(diagnostics, [])
    assert.doesNotMatch(html, /has-border|figure-image/)
  }
})

test('a border fills the frame with its colour and insets the photo', () => {
  const { html, diagnostics } = render('# B\n::: figure id=pic position=absolute width=300 border=10 border_color=#ffffff\n![](wide.svg)\n:::')
  assert.deepEqual(diagnostics, [])
  assert.match(html, /class="figure-frame has-border editable-object"[^>]*style="[^"]*--figure-border:10px;background-color:#ffffff/)
  assert.match(html, /<div class="figure-image"><img /)
})

test('a border without a colour uses the text colour', () => {
  const { html } = render('# B\n::: figure id=pic width=300 border=3\n![](wide.svg)\n:::')
  assert.match(html, /background-color:currentColor/)
})

test('a masked border fills the outer shape and masks the photo to the inset shape', () => {
  const { html } = render('# B\n::: figure id=pic width=300 border=10 mask=ellipse\n![](wide.svg)\n:::')
  const outer = /<div class="figure-frame has-border[^>]*>/.exec(html)[0], inner = /<div class="figure-image"[^>]*>/.exec(html)[0]
  assert.match(outer, /data-mask="ellipse"/)
  assert.match(outer, /mask-image:url\(/)
  assert.match(inner, /data-mask="ellipse"/)
  assert.match(inner, /mask-image:url\(/)
  const ratio = element => /viewBox%3D%220%200%20([\d.]+)%20([\d.]+)/.exec(element).slice(1).map(Number)
  const [ow, oh] = ratio(outer), [iw, ih] = ratio(inner)
  assert.ok(Math.abs(iw / ih - 2.5) < 0.01, 'the photo keeps the image ratio')
  assert.ok(Math.abs(ow / oh - 300 / (280 / 2.5 + 20)) < 0.01, 'the frame is taller by the border')
})
