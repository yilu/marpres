import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDraftServer } from '../editor/server.mjs'
import { hashSource } from '../editor/source-store.mjs'
import { blankDeckSource } from '../editor/blank-deck.mjs'
import { pickMarkdownFile } from '../editor/file-dialog.mjs'

const first = `---
marp: true
theme: marpres
---

# One

::: box id=words
Hello
:::
`
const second = `---
marp: true
theme: marpres
---

# Two

::: box id=other
There
:::
`

async function renderer(path) {
  const source = await readFile(path, 'utf8')
  return { source, hash: hashSource(source), html: '', css: '', diagnostics: [] }
}

test('open and new switch the editor file, and an explicit path skips the dialog', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'marpres-decks-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'first.md')
  const other = join(dir, 'second.md')
  const created = join(dir, 'fresh.md')
  await writeFile(file, first)
  await writeFile(other, second)
  let openChoice = other
  let saveChoice = created
  const app = await createDraftServer({
    file, port: 0, renderer,
    dialogs: {
      open: async () => openChoice,
      save: async ({ initialDirectory, defaultName }) => {
        assert.equal(initialDirectory, dir)
        assert.equal(defaultName, 'untitled.md')
        return saveChoice
      }
    }
  })
  t.after(() => app.close())
  const html = await (await fetch(app.url)).text()
  const token = /name="editor-token" content="([^"]+)"/.exec(html)[1]
  const headers = { 'Content-Type': 'application/json', Origin: app.url, 'X-Editor-Token': token }
  const post = (path, body = {}) => fetch(app.url + path, { method: 'POST', headers, body: JSON.stringify(body) })

  const denied = await fetch(app.url + '/api/open', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: app.url }, body: '{}' })
  assert.equal(denied.status, 403)

  openChoice = null
  assert.deepEqual(await (await post('/api/open')).json(), { cancelled: true })
  assert.equal(await readFile(file, 'utf8'), first)

  openChoice = join(dir, 'missing.md')
  const missing = await post('/api/open')
  assert.equal(missing.status, 400)
  assert.match((await missing.json()).error, /could not be found/i)
  assert.equal((await (await fetch(app.url + '/api/deck')).json()).sourcePath, file)

  openChoice = file
  const opened = await (await post('/api/open', { path: other })).json()
  assert.equal(opened.sourcePath, other)
  assert.match(opened.source, /# Two/)
  assert.equal(opened.selectedSlide, 1)
  const edited = await (await post('/api/edit', { hash: opened.hash, id: 'other', patch: { dx: 12 } })).json()
  assert.equal(edited.history.canUndo, true)
  assert.match(await readFile(other, 'utf8'), /dx=12/)
  assert.equal(await readFile(file, 'utf8'), first)

  saveChoice = null
  assert.deepEqual(await (await post('/api/new')).json(), { cancelled: true })
  assert.match(await readFile(other, 'utf8'), /dx=12/)

  saveChoice = created
  const made = await (await post('/api/new')).json()
  assert.equal(made.sourcePath, created)
  assert.equal(await readFile(created, 'utf8'), blankDeckSource)
  assert.match(made.source, /# Untitled/)
  assert.equal(await readFile(file, 'utf8'), first)

  const named = join(dir, 'named.md')
  saveChoice = join(dir, 'should-not-be-used.md')
  const byPath = await (await post('/api/new', { path: named })).json()
  assert.equal(byPath.sourcePath, named)
  assert.equal(await readFile(named, 'utf8'), blankDeckSource)
  const existing = await post('/api/new', { path: named })
  assert.equal(existing.status, 400)
  assert.match((await existing.json()).error, /already exists/i)

  saveChoice = join(dir, 'missing-folder', 'deck.md')
  const nowhere = await post('/api/new')
  assert.equal(nowhere.status, 400)
  assert.match((await nowhere.json()).error, /folder does not exist/i)
  assert.equal((await (await fetch(app.url + '/api/deck')).json()).sourcePath, named)
})

test('a file dialog choice can be cancelled or returned', async () => {
  assert.equal(await pickMarkdownFile({ mode: 'open', run: async () => '' }), null)
  assert.equal(await pickMarkdownFile({ mode: 'save', run: async () => '  C:\\Talks\\deck.md  ' }), 'C:\\Talks\\deck.md')
  await assert.rejects(pickMarkdownFile({ mode: 'rename', run: async () => 'x' }), /open or save/)
})
