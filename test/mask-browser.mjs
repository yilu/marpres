import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'
import { assertReopensSame } from './reopen-check.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marpres-mask-')), file = join(dir, 'deck.md')
const source = `---
marp: true
theme: marpres
---
# Masks

::: figure id=pic position=absolute dx=200 dy=160 width=320
![Wide](wide.svg)
:::
`
await writeFile(file, source)
await writeFile(join(dir, 'wide.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><rect width="320" height="160" fill="#1565c0"/></svg>')

let app, browser
try {
  app = await createDraftServer({ file, port: 0, ui: 'gui' })
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(app.url)
  await page.waitForSelector('#deck .current-slide [data-edit-id="pic"]')
  const saved = async action => {
    const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('/api/'))
    await action(); const result = await response
    assert.equal(result.status(), 200, await result.text())
    await page.waitForFunction(() => !document.body.classList.contains('saving'))
  }
  await page.click('#layers-tab')
  await page.locator('#layer-list [data-layer-id="pic"]').click()
  await page.click('#format-tab')
  assert.equal(await page.locator('#mask-current-label').textContent(), 'None')
  await page.click('#mask-menu-toggle')
  await saved(() => page.click('#mask-groups [data-mask-shape="star"]'))
  const masked = await readFile(file, 'utf8')
  assert.match(masked, /id=pic[^\n]*mask=star/, 'Choosing a mask writes it to the figure')
  assert.match(masked, /crop=/, 'An uncropped wide image starts the mask as a centred square')
  assert.equal(await page.locator('#mask-current-label').textContent(), 'Star')
  assert.equal(await page.locator('#start-direct-crop').textContent(), 'Edit mask & crop')
  const frame = page.locator('#deck .current-slide .figure-frame[data-edit-id="pic"]')
  assert.equal(await frame.getAttribute('data-mask'), 'star')
  assert.match(await frame.evaluate(el => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage), /url\("data:image\/svg\+xml/, 'The mask clips the frame without drawing the shape')
  const box = await frame.evaluate(el => ({ width: el.offsetWidth, height: el.offsetHeight }))
  assert.ok(Math.abs(box.width - box.height) < 2, `The first mask on a wide image is square: ${box.width} by ${box.height}`)

  await page.click('#start-direct-crop')
  await page.waitForSelector('.crop-window.is-masked')
  await page.click('#cancel-direct-crop')

  await saved(() => page.click('#clear-mask'))
  assert.doesNotMatch(await readFile(file, 'utf8'), /mask=/, 'Remove clears the mask')
  assert.equal(await page.locator('#deck .current-slide [data-mask]').count(), 0)
  await saved(() => page.click('#undo'))
  assert.equal(await readFile(file, 'utf8'), masked, 'Removing a mask is one undo step')

  assert.deepEqual(errors, [])
  await assertReopensSame({ page, browser, file, name: 'mask' })
  console.log('Mask browser checks passed: star clip, square start crop, mask editor, removal undo, reopen.')
} finally { await browser?.close(); await app?.close(); await rm(dir, { recursive: true, force: true }) }
