import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marpres-history-')), file = join(dir, 'deck.md')
const source = '---\nmarp: true\ntheme: marpres\n---\n# History\n\n::: box id=note position=absolute dx=100 dy=100 width=300\nHello\n:::\n'
await writeFile(file, source)

let app, browser
try {
  app = await createDraftServer({ file, port: 0, ui: 'gui' })
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(app.url)
  await page.waitForSelector('#deck .current-slide [data-edit-id="note"]')
  assert.equal(await page.locator('#undo-menu-toggle').isDisabled(), true, 'No history, no menu')

  // Three saved changes; history lives on the server, so a reload shows them.
  const versions = [source]
  for (const patch of [{ dx: 150 }, { width: 400 }, { dy: 200 }]) {
    await page.evaluate(async patch => {
      const token = document.querySelector('meta[name="editor-token"]').content
      const headers = { 'Content-Type': 'application/json', 'X-Editor-Token': token }
      const { hash } = await (await fetch('/api/status')).json()
      const response = await fetch('/api/edit', { method: 'POST', headers, body: JSON.stringify({ hash, id: 'note', patch }) })
      if (!response.ok) throw new Error(await response.text())
    }, patch)
    versions.push(await readFile(file, 'utf8'))
  }
  await page.reload()
  await page.waitForSelector('#deck .current-slide [data-edit-id="note"]')
  await page.waitForFunction(() => !document.querySelector('#undo-menu-toggle').disabled)

  const undoCalls = []
  page.on('request', request => { if (request.method() === 'POST' && /\/api\/(undo|redo)$/.test(request.url())) undoCalls.push(JSON.parse(request.postData())) })
  const history = async action => {
    const response = page.waitForResponse(r => /\/api\/(undo|redo)$/.test(r.url()))
    await action(); assert.equal((await response).status(), 200)
    await page.waitForFunction(() => !document.body.classList.contains('saving'))
  }

  await page.click('#undo-menu-toggle')
  const items = page.locator('#history-menu .history-menu-item')
  assert.deepEqual(await items.allTextContents(), ['Move — “Hello”', 'Resize — “Hello”', 'Move — “Hello”'], 'Most recent change first')
  assert.equal(await page.locator('#undo-menu-toggle').getAttribute('aria-expanded'), 'true')
  await items.nth(2).hover()
  assert.equal(await page.locator('#history-menu .history-menu-footer').textContent(), 'Undo 3 changes')
  assert.equal(await page.locator('#history-menu .is-in-range').count(), 3, 'Pointing at an entry highlights everything it undoes')
  await history(() => items.nth(2).click())
  await page.waitForFunction(() => document.querySelector('#redo-menu-toggle') && !document.querySelector('#redo-menu-toggle').disabled)
  assert.equal(await readFile(file, 'utf8'), versions[0], 'Undo to the chosen entry')
  assert.deepEqual(undoCalls.map(body => body.steps), [3], 'Three steps are one request')
  assert.equal(await page.locator('#undo').isDisabled(), true)

  await page.click('#redo', { button: 'right' })
  assert.deepEqual(await items.allTextContents(), ['Move — “Hello”', 'Resize — “Hello”', 'Move — “Hello”'], 'Right-click opens the redo history')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.locator('#history-menu .history-menu-footer').textContent(), 'Redo 2 changes')
  await history(() => page.keyboard.press('Enter'))
  await page.waitForFunction(() => !document.querySelector('#undo').disabled)
  assert.equal(await readFile(file, 'utf8'), versions[2], 'Redo through the chosen entry')

  await page.click('#undo-menu-toggle')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#history-menu').isHidden(), true, 'Escape closes the menu')
  await history(() => page.click('#undo'))
  assert.equal(await readFile(file, 'utf8'), versions[1], 'The Undo button still undoes one step')
  assert.deepEqual(undoCalls.at(-1), { hash: undoCalls.at(-1).hash }, 'A single undo sends no steps')

  assert.deepEqual(errors, [])
  console.log('History menu browser checks passed: labels, range highlight, multi-step undo in one request, right-click redo, keyboard, single-step buttons.')
} finally { await browser?.close(); await app?.close(); await rm(dir, { recursive: true, force: true }) }
