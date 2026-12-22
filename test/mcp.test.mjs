import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDraftServer } from '../editor/server.mjs'
import { hashSource } from '../editor/source-store.mjs'
import { MarpresEditor } from '../editor/mcp-editor.mjs'
import { callTool } from '../editor/mcp-tools.mjs'

const square = fileURLToPath(new URL('./fixtures/square.svg', import.meta.url))
const source = `---
marp: true
theme: marpres
---

# One

::: box id=words
Hello
:::
`

async function renderer(path) {
  const text = await readFile(path, 'utf8')
  return { source: text, hash: hashSource(text), html: '<section>hidden</section>', css: 'hidden', diagnostics: [] }
}

async function editorFor(t) {
  const dir = await mkdtemp(join(tmpdir(), 'marpres-mcp-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'talk.md')
  await writeFile(file, source)
  const app = await createDraftServer({ file, port: 0, renderer })
  t.after(() => app.close())
  return { dir, file, editor: new MarpresEditor(app.url), url: app.url }
}

test('the harness can make the edits a person makes in the editor', async t => {
  const { file, editor } = await editorFor(t)
  const deck = await callTool('get_deck', {}, editor)
  assert.equal(deck.sourcePath, file)
  assert.equal(deck.slides.length, 1)
  assert.equal(deck.objects[0].id, 'words')
  assert.equal(deck.objects[0].content.trim(), 'Hello')
  assert.equal('html' in deck, false)
  assert.equal('css' in deck, true)

  const moved = await callTool('edit_objects', { edits: [{ id: 'words', patch: { position: 'absolute', dx: 40, dy: 24, width: 300 } }] }, editor)
  assert.equal(moved.objects[0].options.dx, 40)
  assert.match(await readFile(file, 'utf8'), /dx=40/)

  const rewritten = await callTool('set_text', { id: 'words', content: 'Changed' }, editor)
  assert.equal(rewritten.objects[0].content.trim(), 'Changed')
  const undone = await callTool('undo', {}, editor)
  assert.equal(undone.objects.find(object => object.id === 'words').content.trim(), 'Hello')
  const redone = await callTool('redo', {}, editor)
  assert.equal(redone.objects.find(object => object.id === 'words').content.trim(), 'Changed')

  const shape = await callTool('insert_shape', { slide: 1, shape: 'ellipse' }, editor)
  assert.equal(shape.objects[0].kind, 'shape')
  assert.equal(shape.objects[0].options.shape, 'ellipse')
  assert.equal(shape.objects[0].options.rotate, 0)

  const image = await callTool('insert_image', { slide: 1, path: square }, editor)
  assert.equal(image.objects[0].kind, 'figure')
  assert.equal(image.objects[0].options.position, 'absolute')
  assert.match(image.objects[0].content, /figures\/imported\//)
  assert.equal(JSON.stringify(image).includes('base64'), false)

  const text = await callTool('insert_text', { slide: 1, content: 'A label' }, editor)
  assert.equal(text.objects[0].content.trim(), 'A label')
  assert.equal(text.objects[0].options.position, 'absolute')
  await assert.rejects(callTool('insert_text', { slide: 1, content: 'Nope', panel: 1 }, editor), /Panel does not exist/)

  const added = await callTool('edit_slide', { action: 'add', slide: 1, title: 'Extra' }, editor)
  assert.equal(added.slides.length, 2)
  assert.equal(added.selectedSlide, 2)
  assert.equal(added.slides[1].title, 'Extra')

  const noted = await callTool('set_notes', { slide: 1, notes: 'Speak this' }, editor)
  assert.equal(noted.slides[0].notes, 'Speak this')
  const dark = await callTool('set_appearance', { slide: 1, appearance: 'dark' }, editor)
  assert.equal(dark.slides[0].appearance, 'dark')

  const themed = await callTool('set_theme', { theme: { body_size: 30 }, css: 'section { }' }, editor)
  assert.equal(themed.theme.body_size, 30)
  assert.equal(themed.theme.title_size, 47.84)
  assert.equal(themed.css, 'section { }')

  const removed = await callTool('delete_object', { id: shape.selectedId }, editor)
  assert.equal(removed.deleted, shape.selectedId)
  assert.equal((await callTool('get_deck', {}, editor)).objects.some(object => object.id === shape.selectedId), false)
})

test('a missing editor is reported without a stack of requests', async () => {
  const editor = new MarpresEditor('http://127.0.0.1:1')
  await assert.rejects(callTool('get_deck', {}, editor), /npm run dev/)
})

test('the stdio server lists the editor tools and reads the open deck', async t => {
  const { url } = await editorFor(t)
  const child = spawn(process.execPath, [fileURLToPath(new URL('../editor/mcp.mjs', import.meta.url))], {
    env: { ...process.env, MARPRES_URL: url },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  t.after(() => { child.kill(); })
  let buffer = ''
  const waiters = new Map()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    let newline
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      if (!line.trim()) continue
      const message = JSON.parse(line)
      const waiter = waiters.get(message.id)
      if (waiter) { waiters.delete(message.id); waiter(message) }
    }
  })
  const request = message => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No response for ${message.method}`)), 8000)
    waiters.set(message.id, value => { clearTimeout(timer); resolve(value) })
    child.stdin.write(JSON.stringify(message) + '\n')
  })

  const initialized = await request({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } } })
  assert.equal(initialized.result.protocolVersion, '2024-11-05')
  assert.match(initialized.result.instructions, /1280 by 720/)
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')

  const listed = await request({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  const names = listed.result.tools.map(tool => tool.name)
  for (const name of ['get_deck', 'edit_objects', 'set_text', 'insert_text', 'insert_shape', 'insert_image', 'delete_object', 'edit_slide', 'set_notes', 'set_theme', 'set_appearance', 'undo', 'redo']) {
    assert.equal(names.includes(name), true, name)
  }
  assert.equal(names.includes('resolve_comment'), false)
  assert.equal(names.includes('open_deck'), false)

  const read = await request({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_deck', arguments: {} } })
  const body = JSON.parse(read.result.content[0].text)
  assert.equal(body.slides[0].title, 'One')
  assert.equal(read.result.isError, undefined)

  const missing = await request({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope', arguments: {} } })
  assert.equal(missing.result.isError, true)

  const unknown = await request({ jsonrpc: '2.0', id: 5, method: 'resources/list' })
  assert.equal(unknown.error.code, -32601)
})
