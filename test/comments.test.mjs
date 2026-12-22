import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addComment, readComments, stripComments, updateComment } from '../editor/comments.mjs'
import { changeSlide, hashSource, mapSource } from '../editor/source-store.mjs'
import { createDraftServer } from '../editor/server.mjs'
import { renderSource } from '../scripts/render.mjs'

const deck = `---
marp: true
theme: marpres
---

# One

::: box id=words
Hello
:::
`

test('a comment is stored on the slide and omitted from the rendered deck', async () => {
  const added = addComment(deck, { slide: 1, x: 40, y: 24, objectId: 'words', text: '  Make it larger  ' })
  const [comment] = readComments(added)
  assert.equal(comment.slide, 1)
  assert.equal(comment.x, 40)
  assert.equal(comment.y, 24)
  assert.equal(comment.objectId, 'words')
  assert.equal(comment.text, 'Make it larger')
  assert.equal(comment.resolved, false)
  assert.equal(mapSource(added).slides.length, 1)
  assert.match(stripComments(added), /Hello/)
  assert.doesNotMatch(stripComments(added), /Make it larger/)
  const rendered = await renderSource(added)
  assert.equal(rendered.html.includes('Make it larger'), false)
  assert.equal(rendered.hash, hashSource(added))
})

test('blank, missing, and fenced comments are not accepted as pins', () => {
  assert.throws(() => addComment(deck, { slide: 1, x: 1, y: 1, text: '   ' }), /needs text/i)
  assert.throws(() => addComment(deck, { slide: 1, x: 1, y: 1, text: 'Nope -->' }), /terminator/i)
  assert.throws(() => addComment(deck, { slide: 1, x: 1, y: 1, objectId: 'missing', text: 'Where?' }), /not on this slide/i)
  const fenced = `${deck}\n\`\`\`md\n<!-- marpres-comment\n{"id":"c12345678","x":1,"y":1,"objectId":null,"text":"Literal","resolved":false,"reply":null}\n-->\n\`\`\`\n`
  assert.deepEqual(readComments(fenced), [])
  assert.equal(stripComments(fenced), fenced)
  assert.throws(() => readComments(`${deck}\n<!-- marpres-comment\nnot-json\n-->\n`), /not valid/i)
})

test('duplicating a slide copies its comment onto the new objects, and deleting the slide removes it', () => {
  const added = addComment(deck, { slide: 1, x: 12, y: 18, objectId: 'words', text: 'Bigger' })
  const copied = changeSlide(added, 'duplicate', 1).source
  const comments = readComments(copied)
  assert.equal(comments.length, 2)
  assert.notEqual(comments[0].id, comments[1].id)
  assert.equal(comments[1].slide, 2)
  assert.equal(comments[1].text, 'Bigger')
  const copy = mapSource(copied).objects.find(object => object.slide === 2 && object.kind === 'box')
  assert.equal(comments[1].objectId, copy.id)
  const removed = changeSlide(copied, 'delete', 2).source
  assert.equal(readComments(removed).length, 1)
  assert.equal(readComments(removed)[0].slide, 1)
})

test('the editor can resolve a posted comment', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'marpres-comments-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'talk.md')
  await writeFile(file, deck)
  const renderer = async path => {
    const source = await readFile(path, 'utf8')
    return { source, hash: hashSource(source), html: '', css: '', diagnostics: [] }
  }
  const app = await createDraftServer({ file, port: 0, renderer })
  t.after(() => app.close())
  const html = await (await fetch(app.url)).text()
  const token = /name="editor-token" content="([^"]+)"/.exec(html)[1]
  const opened = await (await fetch(app.url + '/api/deck')).json()
  const posted = await (await fetch(app.url + '/api/comment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: app.url, 'X-Editor-Token': token },
    body: JSON.stringify({ hash: opened.hash, action: 'add', slide: 1, x: 80, y: 90, objectId: 'words', text: 'Move this up' })
  })).json()
  assert.equal(posted.comments.length, 1)
  assert.equal(posted.comments[0].text, 'Move this up')
  const resolved = await (await fetch(app.url + '/api/comment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: app.url, 'X-Editor-Token': token },
    body: JSON.stringify({ hash: posted.hash, action: 'resolve', id: posted.comments[0].id, reply: 'Moved it to y 40.' })
  })).json()
  assert.equal(resolved.comments[0].resolved, true)
  assert.equal(resolved.comments[0].reply, 'Moved it to y 40.')
  const reopened = await (await fetch(app.url + '/api/comment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: app.url, 'X-Editor-Token': token },
    body: JSON.stringify({ hash: resolved.hash, action: 'reopen', id: posted.comments[0].id })
  })).json()
  assert.equal(reopened.comments[0].resolved, false)
  const cleared = updateComment(await readFile(file, 'utf8'), posted.comments[0].id, { action: 'delete' })
  assert.deepEqual(readComments(cleared), [])
})
