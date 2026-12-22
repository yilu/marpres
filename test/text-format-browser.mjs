import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-chromium'
import { createDraftServer } from '../editor/server.mjs'
import { assertReopensSame } from './reopen-check.mjs'

const dir = await mkdtemp(join(tmpdir(), 'marpres-text-format-')), file = join(dir, 'deck.md')
const original = `---
marp: true
theme: marpres
---
# Text formatting

::: box id=t position=absolute dx=100 dy=140 width=520 height=320
First paragraph of text

Second paragraph
:::

::: box id=u position=absolute dx=700 dy=140 width=400 line_height=1.5
Another box
:::
`
await writeFile(file, original)
await mkdir('dist/validation', { recursive: true })
let app, browser
try {
  app = await createDraftServer({ file, port: 0 })
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } }), errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(app.url); await page.waitForSelector('#deck .current-slide')
  const box = () => page.locator('#deck .current-slide [data-edit-id="t"]')
  const options = async () => JSON.parse(await box().getAttribute('data-edit-options'))
  const saved = async (path, action) => {
    const pending = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(path))
    await action(); const response = await pending
    assert.equal(response.status(), 200, await response.text())
    await page.waitForFunction(() => !document.body.classList.contains('saving'))
  }
  const fill = async (name, value) => { const field = page.locator(`#text-format-form [name="${name}"]`); await field.fill(String(value)); await field.press('Enter') }
  await box().click()
  assert.equal(await page.locator('#text-format-form').isVisible(), true)

  // Font picker lists installed fonts, each in its own face, and applies a family.
  await page.click('#font-picker-button')
  await page.waitForSelector('#font-picker:popover-open .font-heading')
  await page.waitForFunction(() => [...document.querySelectorAll('#font-picker .font-heading')].some(heading => heading.textContent === 'All fonts'))
  assert.ok(await page.locator('#font-picker .font-heading', { hasText: 'All fonts' }).count(), 'The picker lists installed fonts')
  assert.ok(await page.locator('#font-picker .font-heading', { hasText: 'Theme fonts' }).count(), 'The picker offers the deck fonts first')
  await page.locator('#font-picker .font-search').fill('Georgia')
  const georgia = page.locator('#font-picker .font-option[data-value="Georgia"]')
  assert.match(await georgia.locator('span').first().evaluate(e => e.style.fontFamily), /Georgia/)
  await page.screenshot({ path: 'dist/validation/font-picker.png' })
  await saved('/api/edit', () => georgia.click())
  assert.equal((await options()).font_family, 'Georgia')
  assert.equal(await page.locator('#font-picker-button .font-picker-name').textContent(), 'Georgia')
  await page.click('#font-picker-button')
  assert.ok(await page.locator('#font-picker .font-heading', { hasText: 'Recently used' }).count(), 'A chosen font becomes recent')
  await page.locator('#font-picker .font-search').fill('My Custom Face')
  await saved('/api/edit', () => page.locator('#font-picker .font-search').press('Enter'))
  assert.equal((await options()).font_family, 'My Custom Face', 'Enter applies a typed family when nothing is installed under that name')

  // Size presets, grow/shrink buttons and the keyboard shortcut.
  await page.click('#font-size-menu-button')
  await saved('/api/edit', () => page.locator('#font-size-menu .size-option', { hasText: /^40$/ }).click())
  assert.equal((await options()).font, 40)
  await saved('/api/edit', () => page.click('#font-grow'))
  assert.equal((await options()).font, 44)
  await saved('/api/edit', () => page.click('#font-shrink'))
  assert.equal((await options()).font, 40)
  await page.locator('#workspace').focus()
  await saved('/api/edit', () => page.keyboard.press('Control+Shift+Period'))
  assert.equal((await options()).font, 44)

  // Character, paragraph and text box settings.
  await saved('/api/edit', () => fill('letter_spacing', 2))
  await saved('/api/edit', () => page.locator('#text-format-form [name="caps"]').selectOption('small-caps'))
  await saved('/api/edit', () => page.locator('#text-format-form [data-preset-for="line_height"]').selectOption('2'))
  await saved('/api/edit', () => fill('space_after', 12))
  await saved('/api/edit', () => page.locator('#text-format-form [data-field="valign"][data-value="center"]').click())
  await saved('/api/edit', () => fill('padding_all', 10))
  await page.locator('#padding-each').check()
  await saved('/api/edit', () => fill('padding_left', 30))
  await saved('/api/edit', () => page.locator('#style-form [data-field="align"][data-value="justify"]').click())
  assert.deepEqual(await options(), { position: 'absolute', dx: 100, dy: 140, width: 520, height: 320, id: 't', font_family: 'My Custom Face', font: 44, letter_spacing: 2, caps: 'small-caps', line_height: 2, space_after: 12, valign: 'center', padding: [10, 10, 10, 30], align: 'justify' })
  const computed = await box().evaluate(element => {
    const style = getComputedStyle(element), second = getComputedStyle(element.children[1])
    return { letterSpacing: style.letterSpacing, caps: style.fontVariantCaps, lineHeight: style.lineHeight, justify: style.justifyContent, padding: style.padding, align: style.textAlign, gap: second.marginTop }
  })
  assert.deepEqual(computed, { letterSpacing: '2px', caps: 'small-caps', lineHeight: '88px', justify: 'center', padding: '10px 10px 10px 30px', align: 'justify', gap: '12px' })
  assert.equal(await page.locator('#text-format-form [data-field="valign"][data-value="center"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('#text-format-form [name="line_height"]').inputValue(), '2')

  // Toolbar line spacing takes any decimal, offers presets, steps with arrows, and rejects out-of-range values.
  const spacing = page.locator('#line-height-input')
  const lineHeight = () => box().evaluate(element => getComputedStyle(element).lineHeight)
  assert.equal(await spacing.inputValue(), '2.0')
  await spacing.fill('1.37')
  await saved('/api/edit', () => spacing.press('Enter'))
  assert.equal((await options()).line_height, 1.37)
  assert.equal(parseFloat(await lineHeight()).toFixed(2), (44 * 1.37).toFixed(2))
  assert.equal(await page.locator('#text-format-form [name="line_height"]').inputValue(), '1.37', 'The inspector shows the toolbar value')
  await page.click('#line-height-menu-button')
  await page.waitForSelector('#line-height-menu:popover-open .size-option')
  assert.deepEqual(await page.locator('#line-height-menu .size-option').allTextContents(), ['1.0', '1.15', '1.5', '2.0', '2.5', '3.0'])
  await saved('/api/edit', () => page.locator('#line-height-menu .size-option', { hasText: /^2\.0$/ }).click())
  assert.equal((await options()).line_height, 2)
  await saved('/api/edit', () => spacing.press('ArrowUp'))
  assert.equal((await options()).line_height, 2.1)
  const beforeInvalid = await readFile(file, 'utf8')
  await spacing.fill('7')
  await spacing.press('Enter')
  await page.waitForFunction(() => /0\.5 to 5/.test(document.querySelector('#status').textContent))
  assert.equal(await readFile(file, 'utf8'), beforeInvalid, 'An out-of-range spacing is not saved')
  assert.equal(await spacing.inputValue(), '2.1')
  await spacing.fill('')
  await saved('/api/edit', () => spacing.press('Enter'))
  assert.equal((await options()).line_height, undefined, 'Clearing the box returns to the deck spacing')
  await spacing.fill('2')
  await saved('/api/edit', () => spacing.press('Enter'))
  assert.equal((await options()).line_height, 2)

  // Two boxes with different spacing show Mixed; one value applies to both in one undo step.
  const other = page.locator('#deck .current-slide [data-edit-id="u"]')
  await other.click({ modifiers: ['Shift'] })
  assert.equal(await spacing.inputValue(), '')
  assert.equal(await spacing.getAttribute('placeholder'), 'Mixed')
  const beforeShared = await readFile(file, 'utf8')
  await spacing.fill('1.25')
  await saved('/api/batch', () => spacing.press('Enter'))
  assert.equal((await options()).line_height, 1.25)
  assert.equal(JSON.parse(await other.getAttribute('data-edit-options')).line_height, 1.25)
  await saved('/api/undo', () => page.click('#undo'))
  assert.equal(await readFile(file, 'utf8'), beforeShared)
  await page.keyboard.press('Escape'); await box().click()

  // Whole-box highlight, then superscript and highlight on selected words.
  await page.getByRole('button', { name: 'Choose highlight colour', exact: true }).click()
  await saved('/api/edit', () => page.locator('#colour-picker [data-colour="#fff0b3"]').first().click())
  assert.equal((await options()).highlight, '#fff0b3')
  assert.equal(await box().locator('.text-highlight').count(), 2, 'Each paragraph run carries the highlight')
  const editor = page.locator('#content-editor')
  await editor.click()
  await editor.evaluate(element => { const at = element.value.indexOf('Second'); element.setSelectionRange(at, at + 6) })
  await page.waitForFunction(() => !document.querySelector('#style-form [data-word-format="sup"]').disabled)
  await page.click('#style-form [data-word-format="sup"]')
  assert.match(await editor.inputValue(), /<sup>Second<\/sup>/)
  await editor.evaluate(element => { const at = element.value.indexOf('First'); element.setSelectionRange(at, at + 5) })
  await page.getByRole('button', { name: 'Choose highlight colour', exact: true }).click()
  await page.locator('#colour-picker [data-colour="#ccebdd"]').first().click()
  assert.match(await editor.inputValue(), /<mark style="background:#ccebdd">First<\/mark>/)
  assert.equal((await options()).highlight, '#fff0b3', 'Highlighting selected words leaves the box highlight alone')
  await saved('/api/content', () => page.click('#save-content'))
  assert.equal(await box().locator('sup').textContent(), 'Second')
  assert.equal(await box().locator('mark').textContent(), 'First')
  await page.screenshot({ path: 'dist/validation/text-format.png' })

  // Reset clears every text option; undo restores them.
  const beforeReset = await readFile(file, 'utf8')
  await saved('/api/edit', () => page.click('#reset-text-style'))
  assert.deepEqual(await options(), { position: 'absolute', dx: 100, dy: 140, width: 520, height: 320, id: 't' })
  await saved('/api/undo', () => page.click('#undo'))
  assert.equal(await readFile(file, 'utf8'), beforeReset)

  // Theme font fields share the picker.
  await page.click('#theme-toggle')
  const deckFont = page.locator('#theme-dialog [name="font_family"]')
  await page.locator('#theme-dialog .theme-font .font-browse').click()
  await page.waitForSelector('#theme-dialog #font-picker:popover-open')
  await page.locator('#font-picker .font-search').fill('Georgia')
  await page.screenshot({ path: 'dist/validation/theme-font-picker.png' })
  await page.locator('#font-picker .font-option[data-value="Georgia"]').first().click()
  assert.equal(await deckFont.inputValue(), 'Georgia')
  await page.click('#theme-close')

  assert.deepEqual(errors, [])
  await assertReopensSame({ page, browser, file, name: 'text-format' })
  console.log('Text format browser checks passed: font picker, recent and typed fonts, size presets and grow/shrink, toolbar line spacing (decimals, presets, arrows, range, clear, mixed), character, paragraph and text box options, highlight, word superscript, reset/undo and theme font browsing.')
} finally { await browser?.close(); await app?.close(); await rm(dir, { recursive: true, force: true }) }
