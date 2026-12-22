import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marpres-border-')), file = join(dir, 'deck.md')
const source = `---
marp: true
theme: marpres
---
# Borders

::: figure id=pic position=absolute dx=200 dy=100 width=320 crop=0,0,100,50
![Square](square.svg)
:::
`
await writeFile(file, source)
await writeFile(join(dir, 'square.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="#1565c0"/></svg>')

let app, browser
try {
  app = await createDraftServer({ file, port: 0, ui: 'gui' })
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(app.url)
  await page.waitForSelector('#deck .current-slide [data-edit-id="pic"]')
  const frame = () => page.locator('#deck .current-slide [data-edit-id="pic"]')
  const thickness = page.locator('#border-form input[name="border"]'), colour = page.locator('#border-form input[name="border_color"]')
  const saved = async action => {
    const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('/api/'))
    await action(); const result = await response
    assert.equal(result.status(), 200, await result.text())
    await page.waitForFunction(() => !document.body.classList.contains('saving'))
  }
  const set = (input, value) => saved(async () => { await input.fill(value); await input.dispatchEvent('change') })
  const box = () => frame().evaluate(el => {
    const inner = el.querySelector('.figure-image')
    return { width: el.offsetWidth, height: el.offsetHeight, inner: inner && { left: inner.offsetLeft, top: inner.offsetTop, width: inner.offsetWidth, height: inner.offsetHeight }, background: getComputedStyle(el).backgroundColor, text: getComputedStyle(el).color }
  })

  await page.click('#layers-tab')
  await page.locator('#layer-list [data-layer-id="pic"]').click()
  await page.click('#format-tab')
  assert.equal(await page.locator('#border-form').isHidden(), false, 'A figure shows the Border section')
  assert.equal(await thickness.inputValue(), '0', 'No border is thickness 0')
  assert.deepEqual((await box()).inner, null)

  await set(thickness, '10')
  assert.match(await readFile(file, 'utf8'), /id=pic[^\n]* border=10/)
  let rendered = await box()
  assert.deepEqual([rendered.width, rendered.height], [320, 170], 'The figure keeps its width and grows by the border')
  assert.deepEqual(rendered.inner, { left: 10, top: 10, width: 300, height: 150 }, 'The photo is inset by the border and keeps its crop ratio')
  assert.equal(rendered.background, rendered.text, 'Without a colour the border uses the text colour')
  assert.equal(await page.locator('#border-colour-origin').textContent(), 'Inherited from text colour')

  await set(colour, '#ff0000')
  assert.match(await readFile(file, 'utf8'), /border_color=#ff0000/)
  assert.equal((await box()).background, 'rgb(255, 0, 0)')
  assert.equal(await page.locator('#border-text-colour').isHidden(), false)

  await page.click('#mask-menu-toggle')
  await saved(() => page.click('#mask-groups [data-mask-shape="ellipse"]'))
  assert.equal(await frame().getAttribute('data-mask'), 'ellipse', 'The frame is masked to the full shape')
  assert.equal(await frame().locator('.figure-image').getAttribute('data-mask'), 'ellipse', 'The photo is masked to the inset shape')

  // Cropping edits the photo inside the border, and saving adds the border back to the width.
  await page.click('#start-direct-crop')
  await page.waitForSelector('.crop-window')
  assert.equal(await page.locator('.crop-window').evaluate(el => el.style.width), '300px')
  const scale = await frame().evaluate(el => el.getBoundingClientRect().width / el.offsetWidth)
  const handle = await page.locator('.crop-handle-e').boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 - 30 * scale, handle.y + handle.height / 2, { steps: 4 })
  await page.mouse.up()
  await saved(() => page.click('#apply-direct-crop'))
  const after = await readFile(file, 'utf8')
  assert.match(after, /id=pic[^\n]* dx=200 dy=100/, 'The border stays where it was')
  assert.match(after, /id=pic[^\n]* width=290/, 'Width is the cropped photo plus the border')

  await saved(() => page.click('#border-text-colour'))
  assert.doesNotMatch(await readFile(file, 'utf8'), /border_color/)
  await set(thickness, '0')
  assert.doesNotMatch(await readFile(file, 'utf8'), /border=/, 'Thickness 0 removes the border')
  assert.equal((await box()).inner, null)

  assert.deepEqual(errors, [])
  console.log('Figure border browser checks passed: inspector thickness and colour, inset photo, text-colour default, masked border, crop inside the border, removal.')
} finally { await browser?.close(); await app?.close(); await rm(dir, { recursive: true, force: true }) }
