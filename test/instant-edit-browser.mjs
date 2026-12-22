import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'
import { assertReopensSame } from './reopen-check.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marp-instant-'))
const file = join(dir, 'deck.md')
await writeFile(file, `---
marp: true
theme: marpres
---
# Instant edits

::: box id=t position=absolute dx=120 dy=180 width=500 font=30
Changes show before the save finishes.
:::

::: box id=u position=absolute dx=120 dy=360 width=500 font=30
A second box for batch edits.
:::
`)
let browser, app
try {
  app = await createDraftServer({ file, port: 0, ui: 'gui' })
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(app.url)
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Select an object to edit')
  const object = id => page.locator(`#deck [data-edit-id="${id}"]`)
  const style = (id, property) => object(id).evaluate((element, name) => getComputedStyle(element)[name], property)
  const left = id => object(id).evaluate(element => element.getBoundingClientRect().left)
  const scale = () => page.evaluate(() => document.querySelector('#stage').getBoundingClientRect().width / 1280)
  // Hold each save until the test lets it go, to look at the slide while it is in flight.
  let release = null
  await page.route(/\/api\/(edit|batch)$/, async route => { await new Promise(done => { release = done }); await route.continue() })
  const inFlight = async (action, check) => {
    const saved = page.waitForResponse(response => response.request().method() === 'POST' && /\/api\/(edit|batch)$/.test(response.url()))
    await action()
    await page.waitForFunction(() => document.body.classList.contains('saving'))
    await check()
    release()
    assert.equal((await saved).status(), 200)
    await page.waitForFunction(() => !document.body.classList.contains('saving'))
  }

  await object('t').click()
  await inFlight(() => page.locator('#style-form [name="bold"]').check(), async () => {
    assert.equal(await style('t', 'fontWeight'), '700', 'Bold shows while the save is in flight')
  })
  assert.equal(await style('t', 'fontWeight'), '700', 'The saved deck keeps it')
  assert.match(await readFile(file, 'utf8'), /id=t [^\n]*bold=true/)

  await inFlight(async () => { await page.locator('#style-form [name="color"]').evaluate(input => { input.value = '#c0392b'; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })) }) }, async () => {
    assert.equal(await style('t', 'color'), 'rgb(192, 57, 43)', 'Text colour shows at once')
  })

  const before = await left('t')
  await page.locator('#geometry-form [name="dx"]').fill('220')
  await inFlight(() => page.locator('#geometry-form button[type="submit"]').click(), async () => {
    assert.ok(Math.abs(await left('t') - before - 100 * await scale()) < 1, 'A typed position moves the box at once')
  })

  await object('u').click({ modifiers: ['Shift'] })
  await inFlight(() => page.locator('#style-form [name="italic"]').check(), async () => {
    assert.equal(await style('t', 'fontStyle'), 'italic', 'A batch edit shows on every selected box at once')
    assert.equal(await style('u', 'fontStyle'), 'italic')
  })
  await page.keyboard.press('Escape')
  await object('t').click()

  await inFlight(() => page.locator('#reset-text-style').click(), async () => {
    assert.equal(await style('t', 'fontWeight'), '400', 'Resetting styles shows the inherited look at once')
    assert.notEqual(await style('t', 'color'), 'rgb(192, 57, 43)')
  })

  // Saving re-renders the deck without an empty frame and keeps the inspector where it was scrolled.
  await page.setViewportSize({ width: 1500, height: 640 })
  const inspectorTop = await page.evaluate(() => {
    const inspector = document.querySelector('#inspector')
    document.querySelector('#reset-position').scrollIntoView({ block: 'end' })
    window.blankFrames = 0
    const watch = () => { if (!document.querySelector('#deck .current-slide')) window.blankFrames++; if (!window.stopWatch) requestAnimationFrame(watch) }
    requestAnimationFrame(watch)
    return inspector.scrollTop
  })
  assert.ok(inspectorTop > 0, 'The inspector is scrolled for this check')
  await inFlight(() => page.locator('#style-form [name="underline"]').check(), async () => {
    assert.equal(await style('t', 'textDecorationLine'), 'underline', 'Underline shows while the save is in flight')
  })
  assert.equal(await page.evaluate(() => { window.stopWatch = true; return window.blankFrames }), 0, 'The slide stays painted while saving')
  assert.equal(await page.evaluate(() => document.querySelector('#inspector').scrollTop), inspectorTop, 'Saving keeps the inspector scroll')
  await page.setViewportSize({ width: 1500, height: 980 })

  // A save that never arrives puts the slide back to what the file holds.
  await page.unroute(/\/api\/(edit|batch)$/)
  const savedSource = await readFile(file, 'utf8')
  const weight = await style('t', 'fontWeight')
  await page.route(/\/api\/edit$/, route => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Refused for this test.', code: 'INVALID' }) }))
  await page.locator('#style-form [name="bold"]').click()
  await page.waitForFunction(() => !document.body.classList.contains('saving'))
  assert.equal(await page.locator('#style-form [name="bold"]').isChecked(), false, 'The Bold box returns to the saved state')
  await page.waitForFunction(expected => getComputedStyle(document.querySelector('#deck [data-edit-id="t"]')).fontWeight === expected, weight)
  assert.equal(await readFile(file, 'utf8'), savedSource, 'A refused save changes nothing')
  await page.unroute(/\/api\/edit$/)

  assert.deepEqual(errors, [])
  await assertReopensSame({ page, browser, file, name: 'instant-edit' })
  console.log('Instant edit browser checks passed: bold, colour, typed position, batch italics, style reset and underline show before the save returns; the slide stays painted and the inspector keeps its scroll; the saved deck keeps the edits; a refused save restores the slide.')
} finally {
  await browser?.close()
  await app?.close()
  await rm(dir, { recursive: true, force: true })
}
