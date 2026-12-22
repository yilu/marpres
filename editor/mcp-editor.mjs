// HTTP client for the local Marpres editor. The open deck stays the source of truth.
import { readFile, stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'

const maxImageBytes = 10 * 1024 * 1024

export class EditorError extends Error {
  constructor(message) {
    super(message)
    this.name = 'EditorError'
  }
}

export class MarpresEditor {
  constructor(base = process.env.MARPRES_URL || 'http://127.0.0.1:3030') {
    this.base = String(base).replace(/\/$/, '')
    this.origin = new URL(this.base).origin
    this.token = ''
  }

  async deck() {
    return this.#request('/api/deck')
  }

  async edit(edits) {
    return this.#mutate('/api/batch', { edits })
  }

  async setText(id, content) {
    return this.#mutate('/api/content', { id, content })
  }

  async insertText(slide, content, panel) {
    return this.#mutate('/api/insert', { slide, kind: 'box', content, ...panelField(panel) })
  }

  async insertShape(slide, shape) {
    return this.#mutate('/api/insert', { slide, kind: 'shape', shape })
  }

  async insertImage(slide, file, panel) {
    const image = await readImage(file)
    return this.#mutate('/api/image', { slide, name: image.name, data: image.data, ...panelField(panel) })
  }

  async deleteObject(id) {
    return this.#mutate('/api/delete', { id })
  }

  async editSlide(action, slide, title) {
    return this.#mutate('/api/slide', { action, slide, ...(title === undefined ? {} : { title }) })
  }

  async setNotes(slide, notes) {
    return this.#mutate('/api/notes', { slide, notes })
  }

  async setTheme(theme, css) {
    const current = await this.deck()
    const design = current.design ?? { theme: {}, css: '' }
    const next = {
      theme: mergeTheme(design.theme ?? {}, theme),
      css: css === undefined ? design.css ?? '' : css
    }
    return this.#mutate('/api/theme', next)
  }

  async setAppearance(slide, appearance) {
    return this.#mutate('/api/appearance', { slide, appearance })
  }

  async undo() {
    return this.#mutate('/api/undo', {})
  }

  async redo() {
    return this.#mutate('/api/redo', {})
  }

  async #mutate(path, body) {
    const status = await this.#request('/api/status')
    try {
      return await this.#request(path, { ...body, hash: status.hash })
    } catch (error) {
      if (!/reload the deck/i.test(error.message)) throw error
      const again = await this.#request('/api/status')
      return this.#request(path, { ...body, hash: again.hash })
    }
  }

  async #request(path, body, refreshed = false) {
    if (body && !this.token) await this.#loadToken()
    let response
    try {
      response = await fetch(this.base + path, body ? {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: this.origin,
          'X-Editor-Token': this.token
        },
        body: JSON.stringify(body)
      } : undefined)
    } catch {
      throw new EditorError(`Cannot reach the Marpres editor at ${this.base}. Start it with npm run dev and leave it running.`)
    }
    if (response.status === 403 && body && !refreshed) {
      await this.#loadToken()
      return this.#request(path, body, true)
    }
    const type = response.headers.get('content-type') ?? ''
    const payload = type.includes('json') ? await response.json() : await response.text()
    if (!response.ok) {
      const message = payload && typeof payload === 'object' && payload.error ? payload.error : `The editor returned ${response.status}.`
      throw new EditorError(message)
    }
    return payload
  }

  async #loadToken() {
    let response
    try { response = await fetch(this.base + '/') }
    catch { throw new EditorError(`Cannot reach the Marpres editor at ${this.base}. Start it with npm run dev and leave it running.`) }
    if (!response.ok) throw new EditorError(`The Marpres editor at ${this.base} did not return its page.`)
    const html = await response.text()
    const token = /name="editor-token" content="([^"]+)"/.exec(html)?.[1]
    if (!token) throw new EditorError('The Marpres page did not include an editor token.')
    this.token = token
  }
}

function panelField(panel) {
  return panel == null ? {} : { panel }
}

function mergeTheme(current, patch) {
  if (!patch) return current
  const theme = { ...current, ...patch }
  if (patch.palettes) {
    theme.palettes = {
      light: { ...(current.palettes?.light ?? {}), ...(patch.palettes.light ?? {}) },
      dark: { ...(current.palettes?.dark ?? {}), ...(patch.palettes.dark ?? {}) }
    }
  }
  return theme
}

async function readImage(file) {
  const path = resolve(String(file ?? ''))
  const name = basename(path)
  if (!/\.(png|jpe?g|svg|gif|webp)$/i.test(name)) throw new EditorError('Choose a PNG, JPEG, SVG, GIF, or WebP image.')
  let info
  try { info = await stat(path) }
  catch (error) {
    if (error.code === 'ENOENT') throw new EditorError('That image could not be found.')
    throw new EditorError(`Could not read the image: ${error.message}`)
  }
  if (!info.isFile()) throw new EditorError('Choose an image file.')
  if (info.size > maxImageBytes) throw new EditorError('Image data is required and must be at most 10 MB.')
  const bytes = await readFile(path)
  return { name, data: bytes.toString('base64') }
}
