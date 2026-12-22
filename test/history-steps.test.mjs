import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SourceStore, mapSource } from '../editor/source-store.mjs'
import { describeEdit, describeBatch, describeSlide } from '../editor/history-labels.mjs'

const source = '# One\n\n::: box id=note position=absolute dx=10 dy=10 width=200\nHello\n:::\n'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'marpres-history-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'deck.md')
  await writeFile(file, source)
  return { store: new SourceStore(file), file }
}

test('history lists labels from the next step outward', async t => {
  const { store } = await fixture(t)
  let deck = await store.read()
  deck = await store.edit({ hash: deck.hash, id: 'note', patch: { dx: 40 } })
  deck = await store.edit({ hash: deck.hash, id: 'note', patch: { width: 300 } })
  deck = await store.content({ hash: deck.hash, id: 'note', content: 'Changed' })
  assert.deepEqual(deck.history.undo, ['Edit text — “Hello”', 'Resize — “Hello”', 'Move — “Hello”'])
  assert.deepEqual(deck.history.redo, [])
  deck = await store.undo({ hash: deck.hash })
  assert.deepEqual(deck.history.undo, ['Resize — “Hello”', 'Move — “Hello”'])
  assert.deepEqual(deck.history.redo, ['Edit text — “Hello”'])
})

test('several steps undo and redo in one write', async t => {
  const { store, file } = await fixture(t)
  let deck = await store.read()
  const versions = [deck.source]
  for (const dx of [20, 30, 40]) {
    deck = await store.edit({ hash: deck.hash, id: 'note', patch: { dx } })
    versions.push(deck.source)
  }
  deck = await store.undo({ hash: deck.hash, steps: 3 })
  assert.equal(deck.source, versions[0])
  assert.equal(await readFile(file, 'utf8'), versions[0])
  assert.deepEqual(deck.history.undo, [])
  assert.deepEqual(deck.history.redo, ['Move — “Hello”', 'Move — “Hello”', 'Move — “Hello”'])
  deck = await store.redo({ hash: deck.hash, steps: 2 })
  assert.equal(deck.source, versions[2])
  deck = await store.undo({ hash: deck.hash })
  assert.equal(deck.source, versions[1])
  deck = await store.redo({ hash: deck.hash, steps: 2 })
  assert.equal(deck.source, versions[3])
  assert.equal(deck.history.canRedo, false)
})

test('steps must fit the stack', async t => {
  const { store } = await fixture(t)
  let deck = await store.read()
  deck = await store.edit({ hash: deck.hash, id: 'note', patch: { dx: 20 } })
  for (const steps of [0, 2, 1.5]) await assert.rejects(store.undo({ hash: deck.hash, steps }), /Choose from 1 to 1 steps/)
  await assert.rejects(store.redo({ hash: deck.hash, steps: 1 }), /Nothing to redo/)
})

test('labels name the setting and the object in words, not IDs', () => {
  const { objects, slides } = mapSource([
    '# Intro',
    '::: figure id=pic width=300\n![](photos/IMG_0042.jpeg)\n:::',
    '::: figure id=alt width=300\n![A lake at dusk](lake.png)\n:::',
    '::: box id=p1-greeting\nWishing everyone a **2027** of hope, love, joy and adventures.\n:::',
    '::: shape id=s1 shape=rounded-rect\n:::',
    '---',
    '::: box id=empty\n:::',
  ].join('\n\n'))
  const edit = (id, patch) => describeEdit(id, patch, objects)
  assert.equal(edit('p1-greeting', { line_height: 1.5 }), 'Line spacing 1.5 — “Wishing everyone a 2027 of hope,…”')
  assert.equal(edit('p1-greeting', { font: 24 }), 'Font size 24 px — “Wishing everyone a 2027 of hope,…”')
  assert.equal(edit('p1-greeting', { bold: true, italic: true }), 'Bold on and italic on — “Wishing everyone a 2027 of hope,…”')
  assert.equal(edit('p1-greeting', { bold: true, italic: true, color: '#ff0000' }), 'Format — “Wishing everyone a 2027 of hope,…”')
  assert.equal(edit('pic', { crop: [0, 0, 50, 50], width: 100, dx: 4 }), 'Crop — image IMG_0042.jpeg')
  assert.equal(edit('pic', { mask: 'ellipse', crop: [25, 0, 50, 100], width: 100 }), 'Mask ellipse — image IMG_0042.jpeg')
  assert.equal(edit('alt', { dx: 1, dy: 2 }), 'Move — image “A lake at dusk”')
  assert.equal(edit('alt', { border: 4 }), 'Border 4 px — image “A lake at dusk”')
  assert.equal(edit('alt', { border: null }), 'Remove border — image “A lake at dusk”')
  assert.equal(edit('s1', { width: 90, dx: 3 }), 'Resize — rounded rectangle')
  assert.equal(edit('empty', { color: '#000000' }), 'Text colour — text box')
  assert.equal(describeBatch([{ id: 'pic', patch: { dx: 1 } }, { id: 's1', patch: { dy: 1 } }], objects), 'Move — 2 objects')
  assert.equal(describeBatch([{ id: 'pic', patch: { dx: 1 } }, { id: 's1', patch: { width: 9 } }], objects), 'Edit — 2 objects')
  assert.equal(describeSlide({ action: 'delete', slide: 1 }, slides), 'Delete slide 1 “Intro”')
  assert.equal(describeSlide({ action: 'delete', slide: 2 }, slides), 'Delete slide 2')
})
