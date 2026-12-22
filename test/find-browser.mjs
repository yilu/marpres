import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'
import { assertReopensSame } from './reopen-check.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marp-find-browser-'))
const file = join(dir, 'deck.md')
await writeFile(file, `---
marp: true
theme: marpres
---
# Fruit list

::: box id=a position=absolute dx=120 dy=180 width=500
An apple a day.
:::

::: box id=b position=absolute dx=120 dy=300 width=500
Red **apple** pie
:::

---
# Nothing here

::: box id=c position=absolute dx=120 dy=180 width=500
Bananas only.
:::

---
# Apple orchard

::: box id=d position=absolute dx=120 dy=260 width=500 stage=2
Last apple.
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
  const input = page.locator('#find-input'), count = page.locator('#find-count'), pageLabel = page.locator('#page-label')
  const currentText = () => page.evaluate(() => [...CSS.highlights.get('marpres-find-current') ?? []][0]?.toString())
  const highlighted = () => page.evaluate(() => CSS.highlights.get('marpres-find')?.size ?? 0)
  const currentObject = () => page.evaluate(() => [...CSS.highlights.get('marpres-find-current') ?? []][0]?.startContainer.parentElement.closest('[data-edit-id]')?.dataset.editId ?? 'title')

  assert.equal(await page.locator('#find-toggle use').getAttribute('href'), '#i-search', 'Find uses the magnifying glass icon')
  assert.equal(await page.locator('#find-bar').isVisible(), false)
  await page.keyboard.press('Control+f')
  assert.equal(await page.locator('#find-bar').isVisible(), true, 'Ctrl+F opens the find bar')
  assert.equal(await input.evaluate(element => document.activeElement === element), true, 'The find box takes focus')

  await input.fill('apple')
  assert.equal(await count.textContent(), '1 of 4', 'Matches every slide, case-insensitively')
  assert.equal(await highlighted(), 4, 'All matches are highlighted')
  assert.equal(await currentText(), 'apple')
  assert.equal(await currentObject(), 'a')
  assert.equal(await pageLabel.textContent(), '1 / 3')

  // The current match is painted on the slide itself.
  const box = await page.evaluate(() => { const rect = [...CSS.highlights.get('marpres-find-current')][0].getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height } })
  const pixels = await page.screenshot({ clip: { x: box.x + 1, y: box.y + box.height * 0.15, width: 3, height: 3 } })
  const shot = await page.evaluate(async data => {
    const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
  }, pixels.toString('base64'))
  assert.ok(shot[0] > 220 && shot[1] > 120 && shot[1] < 200 && shot[2] < 120, `The current match shows orange on the slide: ${shot}`)

  await input.press('Enter')
  assert.equal(await count.textContent(), '2 of 4')
  assert.equal(await currentObject(), 'b')
  await input.press('Enter')
  assert.equal(await count.textContent(), '3 of 4', 'Next skips a slide without matches')
  assert.equal(await pageLabel.textContent(), '3 / 3', 'Next moves to the slide holding the match')
  assert.equal(await currentText(), 'Apple', 'Slide titles are searched')
  await page.selectOption('#stage-preview', '0')
  assert.equal(await page.locator('#deck [data-edit-id="d"]').isVisible(), false, 'Fixture hides the stage 2 text')
  await page.click('#find-next')
  assert.equal(await count.textContent(), '4 of 4')
  assert.equal(await currentObject(), 'd')
  assert.equal(await page.locator('#stage-preview').inputValue(), 'all', 'A match in a later reveal shows all reveals')
  assert.equal(await page.locator('#deck [data-edit-id="d"]').isVisible(), true)
  await page.click('#find-next')
  assert.equal(await count.textContent(), '1 of 4', 'Next wraps to the first match')
  assert.equal(await pageLabel.textContent(), '1 / 3')
  await input.press('Shift+Enter')
  assert.equal(await count.textContent(), '4 of 4', 'Shift+Enter goes back, wrapping to the last match')
  await page.click('#find-previous')
  assert.equal(await count.textContent(), '3 of 4', 'The previous arrow goes back')
  await page.keyboard.press('F3')
  assert.equal(await count.textContent(), '4 of 4', 'F3 finds the next match')
  await page.keyboard.press('Shift+F3')
  assert.equal(await count.textContent(), '3 of 4', 'Shift+F3 finds the previous match')

  await input.fill('apple   pie')
  assert.equal(await count.textContent(), '1 of 1', 'A phrase matches across bold text, ignoring extra spaces')
  assert.equal(await currentText(), 'apple pie')
  assert.equal(await pageLabel.textContent(), '1 / 3', 'Typing moves to the first match from the current slide onward, wrapping')
  await input.fill('day. red')
  assert.equal(await count.textContent(), 'No results', 'Separate text boxes never join into one phrase')
  assert.equal(await page.locator('#find-bar').evaluate(element => element.classList.contains('no-results')), true)
  assert.equal(await page.locator('#find-next').isDisabled(), true)
  assert.equal(await highlighted(), 0)
  await input.fill('')
  assert.equal(await count.textContent(), '')

  await input.fill('apple')
  await page.locator('.slide-item[data-slide="2"]').click()
  await page.locator('#deck [data-edit-id="c"]').dblclick()
  await page.locator('#content-editor').fill('Apple bananas.')
  const saved = page.waitForResponse(response => response.request().method() === 'POST' && response.url().includes('/api/'))
  await page.click('#save-content')
  assert.equal((await saved).status(), 200)
  await page.waitForFunction(() => !document.body.classList.contains('saving'))
  await page.waitForFunction(() => /of 5$/.test(document.querySelector('#find-count').textContent))
  assert.equal(await highlighted(), 5, 'Matches refresh after an edit')
  assert.match(await readFile(file, 'utf8'), /Apple bananas\./)

  await input.focus()
  await input.press('Escape')
  assert.equal(await page.locator('#find-bar').isVisible(), false, 'Escape closes the find bar')
  assert.equal(await highlighted(), 0, 'Closing clears the highlights')
  assert.equal(await page.locator('#find-toggle').evaluate(element => document.activeElement === element), true, 'Focus returns to the Find button')
  await page.click('#find-toggle')
  assert.equal(await input.inputValue(), 'apple', 'Reopening keeps the last search')
  assert.match(await count.textContent(), /of 5$/)
  await page.click('#find-toggle')
  assert.equal(await page.locator('#find-bar').isVisible(), false, 'The Find button also closes the bar')
  await page.keyboard.press('Control+f')
  await page.click('#play')
  await page.waitForSelector('body.presenting')
  assert.equal(await page.locator('#find-bar').isVisible(), false, 'Presenting closes find')
  assert.equal(await highlighted(), 0, 'Presenting shows no find highlights')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.body.classList.contains('presenting'))

  assert.deepEqual(errors, [])
  await assertReopensSame({ page, browser, file, name: 'find' })
  console.log('Find browser checks passed: magnifier button, Ctrl+F, whole-deck case-insensitive matches with titles, count, painted highlights, next/previous with wrap (Enter, Shift+Enter, arrows, F3), cross-slide navigation, hidden reveals shown, phrases across formatting, no joining across boxes, no results, refresh after edits, Escape and toggle close, presenting.')
} finally {
  await browser?.close()
  await app?.close()
  await rm(dir, { recursive: true, force: true })
}
