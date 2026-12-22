import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'
import { assertReopensSame } from './reopen-check.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marpres-captions-')), file = join(dir, 'deck.md')
await writeFile(file, `---
marp: true
theme: marpres
---
# Captions

::: figure id=photo position=absolute dx=360 dy=140 width=400
![Harbor](image.svg)
:::

::: caption id=cap caption_for=photo
Harbor at dawn
:::

::: box id=loose position=absolute dx=900 dy=520 width=240
Loose note
:::

---
# Panel caption

:::: panel id=frame
::: figure id=panel-photo width=360
![Panel](image.svg)
:::
::: caption id=panel-cap caption_for=panel-photo
In the caption row
:::
::::
`)
await writeFile(join(dir, 'image.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250"><rect width="400" height="250" fill="#2a6f97"/></svg>')
const optionsIn = (source, id) => source.split('\n').find(line => new RegExp(`^::: \\w+ id=${id}(\\s|$)`).test(line)) ?? ''

let app, browser
try {
  app = await createDraftServer({ file, port: 0, ui: 'gui' })
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(app.url)
  await page.waitForSelector('#deck .current-slide')
  const object = id => page.locator(`#deck .current-slide [data-edit-id="${id}"]`)
  const rect = id => object(id).evaluate(element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })
  const saved = async action => {
    const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('/api/'))
    await action(); const result = await response
    assert.equal(result.status(), 200, await result.text())
    await page.waitForFunction(() => !document.body.classList.contains('saving'))
  }
  const selectFigure = async () => {
    const r = await rect('photo')
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 3)
    await page.waitForSelector('#caption-section:not([hidden])')
  }

  // The image and its caption render as one group, caption above the image in paint order.
  assert.equal(await object('photo').evaluate(element => element.matches('figure.caption-group')), true)
  assert.equal(await object('cap').evaluate(element => element.closest('[data-edit-kind="figure"]')?.dataset.editId), 'photo')
  const photo = await rect('photo'), cap = await rect('cap')
  assert.ok(cap.y >= photo.y + photo.height - 1, 'below-center sits under the image')
  assert.ok(Math.abs(cap.x + cap.width / 2 - (photo.x + photo.width / 2)) < 2, 'below-center is centred on the image')

  // The inspector lists captions and offers the unlinked text on this slide.
  await selectFigure()
  assert.deepEqual(await page.locator('#caption-list [data-caption-id]').evaluateAll(items => items.map(item => item.dataset.captionId)), ['cap'])
  await page.click('#caption-add-toggle')
  const choices = await page.locator('#caption-add-menu [data-caption-add]').evaluateAll(items => items.map(item => item.dataset.captionAdd))
  assert.deepEqual(choices, ['', 'loose'], 'New text box first, then each unlinked text box on the slide')
  await saved(() => page.click('#caption-add-menu [data-caption-add="loose"]'))
  assert.match(optionsIn(await readFile(file, 'utf8'), 'loose'), /caption_for=photo anchor=below-left/)
  assert.doesNotMatch(optionsIn(await readFile(file, 'utf8'), 'loose'), /dx=|position=/)
  assert.equal(await page.locator('#caption-list [data-caption-id]').count(), 2)

  // Changes preview live on the canvas, and Cancel puts the caption back without saving.
  const unchanged = await readFile(file, 'utf8'), savedRect = await rect('cap')
  await page.click('#caption-list [data-caption-id="cap"] [data-caption-action="edit"]')
  await page.waitForSelector('#caption-edit-form:not([hidden])')
  const rotateBox = page.locator('#caption-edit-form [name="caption_rotate"]')
  assert.equal(await rotateBox.isChecked(), false, 'Outside captions stay upright by default')
  await page.click('#caption-edit-form [data-anchor="embed-top-left"]')
  assert.equal(await rotateBox.isChecked(), true, 'Rotate with image follows the embedded default until touched')
  const previewed = await rect('cap'), image0 = await rect('photo')
  assert.ok(previewed.y < image0.y + image0.height / 2 && previewed.x < image0.x + image0.width / 2, 'The anchor change shows at once')
  assert.equal(await page.locator('#caption-edit-form [name="background"], #caption-edit-form [name="color"]').count(), 0, 'Colours belong to the text box, not the caption link')
  await page.locator('#caption-edit-form [name="caption_inset"]').fill('30')
  const inset = await rect('cap')
  assert.ok(Math.abs(inset.x - image0.x - 30 * image0.width / 400) < 2, 'The inset shows at once')
  assert.equal(await readFile(file, 'utf8'), unchanged, 'Previewing does not save')
  await page.click('#caption-edit-close')
  assert.equal(await page.locator('#caption-edit-form').isHidden(), true)
  assert.deepEqual(await rect('cap'), savedRect, 'Cancel restores the caption')
  assert.equal(await readFile(file, 'utf8'), unchanged)

  // Edit a caption's anchor.
  await page.click('#caption-list [data-caption-id="cap"] [data-caption-action="edit"]')
  await page.waitForSelector('#caption-edit-form:not([hidden])')
  await page.click('#caption-edit-form [data-anchor="embed-top-left"]')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#caption-edit-form').isHidden(), true, 'Escape cancels too')
  assert.deepEqual(await rect('cap'), savedRect)
  await page.click('#caption-list [data-caption-id="cap"] [data-caption-action="edit"]')
  await page.waitForSelector('#caption-edit-form:not([hidden])')
  assert.equal(await page.locator('#caption-edit-form [data-anchor="below-left"]').isDisabled(), true, 'An anchor used by another caption is blocked')
  await page.click('#caption-edit-form [data-anchor="embed-bottom-right"]')
  await page.locator('#caption-edit-form [name="caption_rotate"]').uncheck()
  await saved(() => page.click('#caption-edit-form button[type="submit"]'))
  assert.match(optionsIn(await readFile(file, 'utf8'), 'cap'), /anchor=embed-bottom-right/)
  assert.match(optionsIn(await readFile(file, 'utf8'), 'cap'), /caption_rotate=false/, 'Unticking Rotate with image is saved')
  const inside = await rect('cap'), frame = await rect('photo')
  assert.ok(inside.x + inside.width <= frame.x + frame.width && inside.y + inside.height <= frame.y + frame.height, 'Embedded caption stays inside the image')

  // Selecting a text box offers text and background colours, with background opacity.
  await page.mouse.click(inside.x + inside.width / 2, inside.y + inside.height / 2)
  await page.waitForSelector('#text-format-form:not([hidden])')
  assert.equal(await page.locator('#background-opacity-field').isHidden(), true, 'Opacity shows once there is a background')
  const setField = (name, value) => page.evaluate(([name, value]) => {
    const field = document.querySelector('#text-format-form').elements[name]
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }, [name, value])
  await saved(() => setField('background', '#000000'))
  assert.match(optionsIn(await readFile(file, 'utf8'), 'cap'), /background=#000000/)
  assert.equal(await object('cap').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(0, 0, 0)', 'A new background starts solid')
  assert.equal(await page.locator('#background-opacity-field').isVisible(), true)
  await saved(() => setField('background_opacity', '40'))
  assert.match(optionsIn(await readFile(file, 'utf8'), 'cap'), /background_opacity=40/)
  assert.equal(await object('cap').evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0.4)')
  await saved(() => setField('color', '#ffffff'))
  assert.match(optionsIn(await readFile(file, 'utf8'), 'cap'), /color=#ffffff/)
  assert.equal(await object('cap').evaluate(element => getComputedStyle(element).color), 'rgb(255, 255, 255)')
  if (process.env.CAPTIONS_SCREENSHOT) {
    await page.locator('#text-format-form').scrollIntoViewIfNeeded()
    await page.screenshot({ path: process.env.CAPTIONS_SCREENSHOT })
  }
  await selectFigure()

  // Dragging the image moves its captions with it.
  const before = { photo: await rect('photo'), cap: await rect('cap'), loose: await rect('loose') }
  await saved(async () => {
    await page.mouse.move(before.photo.x + 60, before.photo.y + 40)
    await page.mouse.down()
    await page.mouse.move(before.photo.x + 100, before.photo.y + 70, { steps: 6 })
    await page.mouse.up()
  })
  const after = { photo: await rect('photo'), cap: await rect('cap'), loose: await rect('loose') }
  const moved = key => [Math.round(after[key].x - before[key].x), Math.round(after[key].y - before[key].y)]
  assert.notDeepEqual(moved('photo'), [0, 0])
  assert.deepEqual(moved('cap'), moved('photo'), 'Embedded caption moves with the image')
  assert.deepEqual(moved('loose'), moved('photo'), 'Outside caption moves with the image')
  assert.doesNotMatch(optionsIn(await readFile(file, 'utf8'), 'cap'), /dx=/)

  // Dragging a caption snaps it to the nearest free anchor.
  const loose = await rect('loose')
  await page.mouse.click(loose.x + loose.width / 2, loose.y + loose.height / 2)
  await page.waitForSelector('#caption-section[hidden]', { state: 'attached' })
  const image = await rect('photo')
  await saved(async () => {
    await page.mouse.move(loose.x + loose.width / 2, loose.y + loose.height / 2)
    await page.mouse.down()
    await page.mouse.move(image.x + image.width - 20, image.y - 30, { steps: 8 })
    await page.mouse.up()
  })
  assert.match(optionsIn(await readFile(file, 'utf8'), 'loose'), /anchor=above-center/, 'A full-width caption snaps to the centre of the nearest row')
  const snapped = await rect('loose'), placed = await rect('photo')
  assert.ok(snapped.y + snapped.height <= placed.y + 1, 'Snapped caption sits above the image')

  // Layers: captions nest under their image and cannot be re-layered on their own.
  await page.click('#layers-tab')
  const rows = await page.locator('#layer-list [data-layer-id]').evaluateAll(items => items.map(item => [item.dataset.layerId, getComputedStyle(item).getPropertyValue('--layer-depth').trim()]))
  const depth = id => rows.find(([rowId]) => rowId === id)?.[1]
  assert.equal(depth('photo'), '0')
  assert.equal(depth('cap'), '1')
  assert.equal(depth('loose'), '1')
  await page.click('#layer-list [data-layer-id="cap"]')
  assert.equal(await page.locator('#layer-front').isDisabled(), true, 'Linked caption layer order is locked to its image')
  await page.click('#format-tab')

  // Unlink with the X: the caption becomes a free text box where it was.
  await selectFigure()
  await saved(() => page.click('#caption-list [data-caption-id="loose"] [data-caption-action="unlink"]'))
  const unlinked = optionsIn(await readFile(file, 'utf8'), 'loose')
  assert.doesNotMatch(unlinked, /caption_for|anchor=/)
  assert.match(unlinked, /position=absolute/)
  assert.equal(await page.locator('#caption-list [data-caption-id]').count(), 1)

  // Deleting a captioned image asks each time.
  await selectFigure()
  await page.keyboard.press('Delete')
  await page.waitForSelector('#caption-delete-dialog[open]')
  await page.click('#caption-delete-dialog button[value="cancel"]')
  assert.match(await readFile(file, 'utf8'), /id=photo/, 'Cancel keeps the image')
  await page.keyboard.press('Delete')
  await page.waitForSelector('#caption-delete-dialog[open]')
  await saved(() => page.click('#caption-delete-dialog button[value="keep"]'))
  let source = await readFile(file, 'utf8')
  assert.doesNotMatch(source, /id=photo/)
  assert.match(optionsIn(source, 'cap'), /position=absolute/)
  assert.doesNotMatch(optionsIn(source, 'cap'), /caption_for|anchor=/)
  assert.match(optionsIn(source, 'cap'), /background=#000000/, 'A kept caption keeps its text box background')
  await saved(() => page.click('#undo'))
  await selectFigure()
  await page.keyboard.press('Delete')
  await page.waitForSelector('#caption-delete-dialog[open]')
  await saved(() => page.click('#caption-delete-dialog button[value="delete"]'))
  source = await readFile(file, 'utf8')
  assert.doesNotMatch(source, /id=photo|id=cap\b/)
  assert.match(source, /id=loose/)

  // A caption in a panel's caption row previews other anchors over the image and returns on Cancel.
  await page.click('.slide-item[data-slide="2"]')
  const panelImage = await rect('panel-photo'), inRow = await rect('panel-cap')
  assert.equal(await object('panel-cap').evaluate(element => !!element.closest('.panel-caption')), true)
  await page.mouse.click(panelImage.x + panelImage.width / 2, panelImage.y + panelImage.height / 2)
  await page.waitForSelector('#caption-section:not([hidden])')
  await page.click('#caption-list [data-caption-id="panel-cap"] [data-caption-action="edit"]')
  await page.click('#caption-edit-form [data-anchor="above-center"]')
  const lifted = await rect('panel-cap')
  assert.ok(lifted.y + lifted.height <= panelImage.y + 1, 'Row caption previews above the image')
  await page.click('#caption-edit-close')
  assert.equal(await object('panel-cap').evaluate(element => !!element.closest('.panel-caption')), true, 'Cancel puts it back in the caption row')
  assert.deepEqual(await rect('panel-cap'), inRow)
  assert.equal(await page.locator('.caption-preview-overlay').count(), 0)

  assert.deepEqual(errors, [])
  await assertReopensSame({ page, browser, file, name: 'captions' })
  console.log('Caption browser checks passed: grouped render, inspector add/edit/unlink, live preview with cancel (free and panel), blocked anchors, background, group drag, snap, layers, and delete choices.')
} finally { await browser?.close(); await app?.close(); await rm(dir, { recursive: true, force: true }) }
