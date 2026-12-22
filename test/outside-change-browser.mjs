import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marpres-outside-')), file = join(dir, 'deck.md')
const deck = text => `---
marp: true
theme: marpres
---
# Outside changes

::: box id=note
${text}
:::
`
await writeFile(file, deck('Original text'))
let app, browser
try {
  app = await createDraftServer({ file, port: 0, ui: 'gui' })
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(app.url)
  await page.waitForSelector('#deck .current-slide [data-edit-id="note"]')
  const note = () => page.locator('#deck .current-slide [data-edit-id="note"]').textContent()
  const preference = () => page.evaluate(() => localStorage.getItem('marpres.reloadOutsideChanges'))
  const settled = () => page.waitForFunction(() => !document.body.classList.contains('saving') && !document.body.classList.contains('conflicted'))

  await writeFile(file, deck('First outside edit'))
  await page.waitForSelector('body.conflicted')
  assert.match(await page.locator('#status').textContent(), /changed outside the editor/)
  assert.equal(await page.locator('#reload').isVisible(), true, 'Upstream reload prompt is the default')
  assert.equal(await page.locator('#reload-always-field').isVisible(), true, 'A clean page offers Don\'t ask me again')
  assert.match(await note(), /Original text/, 'Nothing reloads before the person answers')
  await page.click('#reload')
  await settled()
  assert.match(await note(), /First outside edit/)
  assert.equal(await preference(), null, 'Reloading alone does not change the preference')

  await writeFile(file, deck('Second outside edit'))
  await page.waitForSelector('body.conflicted')
  await page.check('#reload-always')
  await page.click('#reload')
  await settled()
  assert.equal(await preference(), 'always', 'Don\'t ask me again is persisted')
  assert.equal(await page.locator('#reload-always-field').isVisible(), false)

  await writeFile(file, deck('Third outside edit'))
  await page.waitForFunction(() => document.querySelector('#deck .current-slide [data-edit-id="note"]')?.textContent.includes('Third outside edit'))
  assert.equal(await page.evaluate(() => document.body.classList.contains('conflicted')), false, 'A clean page reloads by itself once chosen')
  assert.equal(await page.locator('#reload-ask').isVisible(), true, 'The way back is offered after an automatic reload')

  await page.reload()
  await page.waitForSelector('#deck .current-slide [data-edit-id="note"]')
  assert.equal(await preference(), 'always', 'The preference survives a browser reload')
  await page.click('#layers-tab')
  await page.locator('#layer-list [data-layer-id="note"]').click()
  await page.click('#format-tab')
  await page.locator('#content-editor').fill('My unsaved draft')
  await writeFile(file, deck('Fourth outside edit'))
  await page.waitForSelector('body.conflicted')
  assert.match(await page.locator('#status').textContent(), /Source changed/, 'Unsaved drafts always get the conflict prompt')
  assert.equal(await page.locator('#reload-always-field').isVisible(), false, 'Don\'t ask me again is not offered with unsaved drafts')
  assert.match(await note(), /Third outside edit/)
  await page.click('#reload')
  await settled()
  assert.match(await note(), /Fourth outside edit/)
  assert.equal(await page.inputValue('#content-editor'), 'My unsaved draft', 'Reload keeps the text draft for review')
  await page.click('#discard-content')

  await writeFile(file, deck('Fifth outside edit'))
  await page.waitForFunction(() => document.querySelector('#deck .current-slide [data-edit-id="note"]')?.textContent.includes('Fifth outside edit'))
  await page.click('#reload-ask')
  assert.equal(await preference(), null, 'Ask before reloading clears the preference')
  await writeFile(file, deck('Sixth outside edit'))
  await page.waitForSelector('body.conflicted')
  assert.equal(await page.locator('#reload-always-field').isVisible(), true)

  assert.deepEqual(errors, [])
  console.log('Outside change browser checks passed: default reload prompt, persisted Don\'t ask me again, automatic reload on clean pages, prompt kept for unsaved drafts, Ask before reloading.')
} finally { await browser?.close(); await app?.close(); await rm(dir, { recursive: true, force: true }) }
