import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'
import { assertReopensSame } from './reopen-check.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marpres-pinning-')), file = join(dir, 'deck.md')
const source = `---
marp: true
theme: marpres
---
# Resizing in flow

::: box id=first
First paragraph sits above.
:::

::: box id=middle
Middle paragraph is resized.
:::

::: box id=last
Last paragraph sits below.
:::

---
# Columns

:::: cols
::: col
::: box id=left
Left column text.
:::
:::
::: col
::: box id=right
Right column text.
:::
:::
::::
`
await writeFile(file, source)
let app, browser
try {
  app = await createDraftServer({ file, port: 0, ui: 'gui' })
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(app.url)
  await page.waitForSelector('#deck .current-slide')
  const object = id => page.locator('#deck .current-slide [data-edit-id="' + id + '"]')
  const rects = ids => Promise.all(ids.map(id => object(id).boundingBox()))
  const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1.5, `${message}: ${actual} vs ${expected}`)
  const saved = async action => {
    const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('/api/'))
    await action(); const result = await response
    assert.equal(result.status(), 200, await result.text())
    await page.waitForFunction(() => !document.body.classList.contains('saving'))
  }
  const select = async id => {
    await page.click('#layers-tab')
    await page.locator('#layer-list [data-layer-id="' + id + '"]').click()
    await page.click('#format-tab')
  }
  const resize = async (field, value) => {
    await page.fill(`#geometry-form [name="${field}"]`, String(value))
    await saved(() => page.click('#geometry-form button[type="submit"]'))
  }

  const [first, middle, last] = await rects(['first', 'middle', 'last'])
  await select('middle')
  await resize('height', 260)
  const [firstAfter, middleAfter, lastAfter] = await rects(['first', 'middle', 'last'])
  assert.ok(middleAfter.height > middle.height + 100, 'The resized box grows')
  for (const [name, before, after] of [['first', first, firstAfter], ['last', last, lastAfter]]) {
    near(after.x, before.x, `${name} keeps x`)
    near(after.y, before.y, `${name} keeps y`)
  }
  assert.match(await readFile(file, 'utf8'), /id=last[^\n]*dy=/, 'The pushed neighbour is pinned with an offset')
  assert.doesNotMatch(await readFile(file, 'utf8'), /id=first[^\n]*d[xy]=/, 'A neighbour that did not move is left alone')
  assert.equal(await page.inputValue('#geometry-form [name="height"]'), '260', 'The resized box stays selected, not a pinned neighbour')
  await saved(() => page.click('#undo'))
  assert.equal(await readFile(file, 'utf8'), source, 'Resize and pinning are one undo step')

  await page.locator('.slide-item[data-slide="2"]').click()
  const [left, right] = await rects(['left', 'right'])
  await select('left')
  await resize('width', 200)
  const [leftAfter, rightAfter] = await rects(['left', 'right'])
  assert.ok(leftAfter.width < left.width - 20, 'The resized column box narrows')
  near(rightAfter.x, right.x, 'The other column keeps x')
  near(rightAfter.y, right.y, 'The other column keeps y')
  await saved(() => page.click('#undo'))
  assert.equal(await readFile(file, 'utf8'), source, 'Width pinning is one undo step')

  assert.deepEqual(errors, [])
  await assertReopensSame({ page, browser, file, name: 'resize-pinning' })
  console.log('Resize pinning browser checks passed: flow neighbours keep their place on height and width resizes, untouched neighbours stay unchanged, one undo step.')
} finally { await browser?.close(); await app?.close(); await rm(dir, { recursive: true, force: true }) }
