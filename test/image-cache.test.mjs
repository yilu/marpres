import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderSource } from '../scripts/render.mjs'

const svg = (width, height) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#287fb8"/></svg>`

test('repeated renders reuse unchanged photos and pick up a replaced one', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'marp-image-cache-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'photo.svg'), svg(300, 100))
  const source = '---\nmarp: true\n---\n# Photo\n::: figure id=photo width=300\n![](photo.svg)\n:::\n'
  const served = []
  const resolveAsset = bytes => { served.push(String(bytes)); return `/api/assets/${served.length}` }
  const first = await renderSource(source, { baseDir: dir, draft: true, resolveAsset })
  assert.match(first.html, /--crop-ratio:3/)
  assert.match(first.html, /src="\/api\/assets\/1"/)
  const again = await renderSource(source, { baseDir: dir, draft: true, resolveAsset })
  assert.equal(served.length, 1, 'An unchanged photo is not read again')
  assert.match(again.html, /src="\/api\/assets\/1"/)
  assert.deepEqual(again.dependencies, first.dependencies)
  await writeFile(join(dir, 'photo.svg'), svg(200, 200))
  const replaced = await renderSource(source, { baseDir: dir, draft: true, resolveAsset })
  assert.equal(served.length, 2, 'A replaced photo is read again')
  assert.match(served[1], /width="200"/)
  assert.match(replaced.html, /src="\/api\/assets\/2"/)
  assert.match(replaced.html, /--crop-ratio:1[;"]/, 'The figure takes the replaced photo’s proportions')
  const separate = await renderSource(source, { baseDir: dir, draft: true, resolveAsset: () => '/elsewhere' })
  assert.match(separate.html, /src="\/elsewhere"/, 'Another asset resolver is not handed this one’s URLs')
})
