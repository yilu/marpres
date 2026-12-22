import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { createDraftServer } from '../editor/server.mjs'

// Every slide must look the same after the deck is closed and its Markdown file is opened again
// by a fresh editor server in a fresh browser profile.
export async function assertReopensSame({ page, browser, file, name, prepare = async () => {} }) {
  await mkdir('dist/validation', { recursive: true })
  const viewport = page.viewportSize() ?? { width: 1500, height: 980 }
  await page.waitForFunction(() => !document.body.classList.contains('saving'))
  const before = await captureSlides(page)
  const app = await createDraftServer({ file, port: 0 })
  const context = await browser.newContext({ viewport })
  try {
    const fresh = await context.newPage()
    await prepare(fresh)
    await fresh.goto(app.url)
    await fresh.waitForSelector('#deck .current-slide')
    const after = await captureSlides(fresh)
    assert.equal(after.length, before.length, `${name}: the reopened deck has a different number of slides`)
    for (let index = 0; index < before.length; index++) {
      const changed = await differentPixels(fresh, before[index], after[index])
      if (changed) {
        await writeFile(`dist/validation/reopen-${name}-${index + 1}-before.png`, before[index])
        await writeFile(`dist/validation/reopen-${name}-${index + 1}-after.png`, after[index])
      }
      assert.equal(changed, 0, `${name}: slide ${index + 1} looks different after reopening (${changed} pixels)`)
    }
  } finally {
    await context.close()
    await app.close()
  }
}

async function captureSlides(page) {
  await page.evaluate(() => document.activeElement?.blur())
  for (let attempt = 0; attempt < 3; attempt++) await page.keyboard.press('Escape')
  if (await page.locator('#zoom-fit').isEnabled()) await page.click('#zoom-fit')
  while (await page.locator('#previous').isEnabled()) await page.click('#previous')
  const shots = []
  for (;;) {
    await page.keyboard.press('Escape')
    if (await page.locator('#stage-preview').isEnabled()) await page.locator('#stage-preview').selectOption('all')
    await page.waitForFunction(() => [...document.querySelectorAll('#deck .current-slide [data-wrap="true"]')].every(box => box.dataset.wrapApplied === 'true'))
    await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.querySelectorAll('#deck .current-slide img')].map(image => image.decode?.().catch(() => {}))]))
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    shots.push(await page.locator('#deck .current-slide').screenshot({ animations: 'disabled' }))
    if (!await page.locator('#next').isEnabled()) break
    await page.click('#next')
  }
  return shots
}

async function differentPixels(page, a, b) {
  return page.evaluate(async ([first, second]) => {
    const load = async data => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, canvas.width, canvas.height)
    }
    const [x, y] = await Promise.all([load(first), load(second)])
    if (x.width !== y.width || x.height !== y.height) return x.width * x.height
    // Two windows may smooth text differently (coloured ClearType fringes or grey edges).
    // ClearType fringes run sideways, so averaged over a 5 by 3 neighbourhood both match.
    // The slide can sit a fraction of a pixel differently, which only blends its outermost pixels.
    const { width, height } = x, at = (px, py) => (py * width + px) * 4
    const mean = (data, px, py) => {
      const sum = [0, 0, 0]
      let count = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = px + dx, ny = py + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const i = at(nx, ny)
        for (let k = 0; k < 3; k++) sum[k] += data[i + k]
        count++
      }
      return sum.map(value => value / count)
    }
    const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
    let changed = 0
    for (let py = 1; py < height - 1; py++) for (let px = 1; px < width - 1; px++) {
      const i = at(px, py)
      if (![0, 1, 2].some(k => Math.abs(x.data[i + k] - y.data[i + k]) > 24)) continue
      const a = mean(x.data, px, py), b = mean(y.data, px, py)
      if (Math.abs(luminance(a) - luminance(b)) > 32 || a.some((value, k) => Math.abs(value - b[k]) > 40)) changed++
    }
    return changed
  }, [a.toString('base64'), b.toString('base64')])
}
