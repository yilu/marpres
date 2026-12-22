import { shapeTypes } from '../engine/shapes.mjs'
import { MarpresEditor } from './mcp-editor.mjs'

const numeric = new Set(['dx', 'dy', 'width', 'height', 'rotate', 'font', 'stroke_width', 'stage', 'layer'])
const flags = new Set(['bold', 'italic', 'underline', 'strike'])

const patchDescription = `Patch keys are the same options a person sets by dragging or using the inspector. dx and dy are the top-left, in slide pixels. The slide is 1280 by 720, and y grows downward. rotate is clockwise degrees from -360 to 360 and applies to shapes. Set position to "absolute" for free placement, or "flow" to return text or a figure to layout. A null value removes that option. width and height are pixels; figures have no height, so resize them with width. crop is four percentages, [left, top, width, height], and fits inside the image. layer is an integer from -99 to 99; a higher layer draws above. Text keys: font (px, 1–400), font_family (comma-separated font names, e.g. "Georgia, serif"), bold, italic, underline, strike, color (#rgb or #rrggbb), align (left, center, right). Shape keys: shape, stroke, stroke_width, fill (hex or "none"), rotate.`

export const toolDefinitions = [
  {
    name: 'get_deck',
    description: 'Read the deck open in the Marpres editor: slides, notes, panels, editable objects, and the theme. Omits rendered HTML. The editor must already be running. Slide coordinates are 1280 by 720, and y grows downward.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        includeSource: { type: 'boolean', description: 'Include the Markdown source. Leave this false unless the Markdown itself is needed.' }
      }
    }
  },
  {
    name: 'edit_objects',
    description: `Change one or more objects. This is how a person moves, resizes, crops, restyles, and reorders. ${patchDescription}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['edits'],
      properties: {
        edits: {
          type: 'array',
          minItems: 1,
          maxItems: 100,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'patch'],
            properties: {
              id: { type: 'string' },
              patch: { type: 'object' }
            }
          }
        }
      }
    }
  },
  {
    name: 'set_text',
    description: 'Replace the Markdown inside a leaf text object (box, caption, or reference). This is the same change as editing the text in the inspector. The id stays the same.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'content'],
      properties: {
        id: { type: 'string' },
        content: { type: 'string', description: 'Markdown for that block, at most 16000 characters. Do not include the surrounding ::: fences.' }
      }
    }
  },
  {
    name: 'insert_text',
    description: 'Insert a text box. Omit panel for free placement at the center of the slide. Pass panel as the 1-based index of a top-level panel on that slide to insert into its flow. get_deck lists those panels.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['slide', 'content'],
      properties: {
        slide: { type: 'integer', minimum: 1 },
        content: { type: 'string' },
        panel: { type: 'integer', minimum: 1 }
      }
    }
  },
  {
    name: 'insert_shape',
    description: `Insert a shape on a slide, free on the canvas. Shapes cannot go in a panel. shape is one of: ${shapeTypes.join(', ')}.`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['slide', 'shape'],
      properties: {
        slide: { type: 'integer', minimum: 1 },
        shape: { type: 'string', enum: [...shapeTypes] }
      }
    }
  },
  {
    name: 'insert_image',
    description: 'Insert an image from a local file, the same as choosing a file in the editor. PNG, JPEG, SVG, GIF, or WebP, at most 10 MB. Omit panel for free placement. The file is copied into the deck\'s figures/imported folder.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['slide', 'path'],
      properties: {
        slide: { type: 'integer', minimum: 1 },
        path: { type: 'string', description: 'Absolute path of the image file.' },
        panel: { type: 'integer', minimum: 1 }
      }
    }
  },
  {
    name: 'delete_object',
    description: 'Delete a shape, a figure, or a leaf text object.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['id'],
      properties: {
        id: { type: 'string' }
      }
    }
  },
  {
    name: 'edit_slide',
    description: 'Add, duplicate, delete, move, or rename a slide. slide is 1-based. add inserts the new slide after that one. move-up and move-down swap with the neighbor. delete refuses to remove the last slide. duplicate gives the copy new object ids. rename and add take title.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['action', 'slide'],
      properties: {
        action: { type: 'string', enum: ['add', 'duplicate', 'delete', 'move-up', 'move-down', 'rename'] },
        slide: { type: 'integer', minimum: 1 },
        title: { type: 'string' }
      }
    }
  },
  {
    name: 'set_notes',
    description: 'Replace a slide\'s speaker notes. Pass an empty string to clear them. Notes cannot contain the HTML comment terminator.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['slide', 'notes'],
      properties: {
        slide: { type: 'integer', minimum: 1 },
        notes: { type: 'string' }
      }
    }
  },
  {
    name: 'set_theme',
    description: 'Change the deck theme or custom CSS. Pass only the theme fields that should change; the rest stay as they are. Theme fields include font_family, title_size, body_size, caption_size, reference_size, footer_size, page_number_size, title_dx, title_dy, footer_dx, footer_dy, page_number_dx, page_number_dy, title_font_family, title_weight, cover_title_size, cover_title_font_family, cover_title_weight, show_page_numbers, appearance (light or dark), and palettes.light / palettes.dark with background, text, title, muted, accent, and rule hex colours. css replaces the deck\'s custom CSS. This is one undoable change.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        theme: { type: 'object' },
        css: { type: 'string' }
      }
    }
  },
  {
    name: 'set_appearance',
    description: 'Set one slide\'s appearance to inherit, light, or dark. inherit follows the deck theme.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['slide', 'appearance'],
      properties: {
        slide: { type: 'integer', minimum: 1 },
        appearance: { type: 'string', enum: ['inherit', 'light', 'dark'] }
      }
    }
  },
  {
    name: 'undo',
    description: 'Undo the last saved edit, the same as the editor\'s Undo button.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} }
  },
  {
    name: 'redo',
    description: 'Redo the last undone edit.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} }
  }
]

const names = new Set(toolDefinitions.map(tool => tool.name))

export function presentDeck(deck, { ids, includeSource = false, scope = 'full' } = {}) {
  const objects = (deck.objects ?? []).map(presentObject)
  const view = {
    sourcePath: deck.sourcePath,
    editingError: deck.editingError ?? null,
    history: deck.history,
    ...(deck.selectedId ? { selectedId: deck.selectedId } : {}),
    ...(deck.selectedSlide ? { selectedSlide: deck.selectedSlide } : {})
  }
  if (scope === 'full' || scope === 'slides') {
    view.slides = (deck.slides ?? []).map(slide => ({
      slide: slide.slide,
      title: slide.title,
      notes: slide.notes ?? '',
      appearance: slide.appearance ?? 'inherit'
    }))
    view.panels = deck.panels ?? []
  }
  if (scope === 'full' || scope === 'objects') {
    view.objects = ids ? objects.filter(object => ids.includes(object.id)) : objects
  }
  if (scope === 'full' || scope === 'theme') {
    view.theme = deck.design?.theme ?? null
    view.css = deck.design?.css ?? ''
  }
  if (includeSource) view.source = deck.source
  return view
}

export async function callTool(name, args = {}, editor = new MarpresEditor()) {
  if (!names.has(name)) throw new Error(`Unknown tool: ${name}`)
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
  if (name === 'get_deck') return presentDeck(await editor.deck(), { includeSource: input.includeSource === true })
  if (name === 'edit_objects') {
    const edits = input.edits
    if (!Array.isArray(edits) || edits.length < 1) throw new Error('edits must contain at least one object.')
    const deck = await editor.edit(edits)
    return presentDeck(deck, { scope: 'objects', ids: edits.map(edit => edit.id) })
  }
  if (name === 'set_text') return presentDeck(await editor.setText(requiredString(input.id, 'id'), requiredString(input.content, 'content', true)), { scope: 'objects', ids: [input.id] })
  if (name === 'insert_text') {
    const deck = await editor.insertText(requiredSlide(input.slide), requiredString(input.content, 'content', true), optionalPanel(input.panel))
    return presentDeck(deck, { scope: 'objects', ids: deck.selectedId ? [deck.selectedId] : undefined })
  }
  if (name === 'insert_shape') {
    const deck = await editor.insertShape(requiredSlide(input.slide), requiredString(input.shape, 'shape'))
    return presentDeck(deck, { scope: 'objects', ids: deck.selectedId ? [deck.selectedId] : undefined })
  }
  if (name === 'insert_image') {
    const deck = await editor.insertImage(requiredSlide(input.slide), requiredString(input.path, 'path'), optionalPanel(input.panel))
    return presentDeck(deck, { scope: 'objects', ids: deck.selectedId ? [deck.selectedId] : undefined })
  }
  if (name === 'delete_object') {
    const id = requiredString(input.id, 'id')
    return { ...presentDeck(await editor.deleteObject(id), { scope: 'slides' }), deleted: id }
  }
  if (name === 'edit_slide') return presentDeck(await editor.editSlide(requiredString(input.action, 'action'), requiredSlide(input.slide), input.title), { scope: 'slides' })
  if (name === 'set_notes') return presentDeck(await editor.setNotes(requiredSlide(input.slide), requiredString(input.notes, 'notes', true)), { scope: 'slides' })
  if (name === 'set_theme') {
    if (input.theme === undefined && input.css === undefined) throw new Error('Pass a theme, css, or both.')
    return presentDeck(await editor.setTheme(input.theme, input.css), { scope: 'theme' })
  }
  if (name === 'set_appearance') return presentDeck(await editor.setAppearance(requiredSlide(input.slide), requiredString(input.appearance, 'appearance')), { scope: 'slides' })
  if (name === 'undo') return presentDeck(await editor.undo())
  if (name === 'redo') return presentDeck(await editor.redo())
  throw new Error(`Unknown tool: ${name}`)
}

function presentObject(object) {
  const options = {}
  for (const [key, value] of Object.entries(object.options ?? {})) {
    if (key === 'crop') options.crop = String(value).split(',').map(Number)
    else if (numeric.has(key) && value !== '' && Number.isFinite(Number(value))) options[key] = Number(value)
    else if (flags.has(key)) options[key] = value === true || value === 'true'
    else options[key] = value
  }
  return {
    id: object.id,
    kind: object.kind,
    slide: object.slide,
    content: object.content,
    contentEditable: object.contentEditable,
    options
  }
}

function requiredString(value, name, allowEmpty = false) {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())) throw new Error(`${name} must be a string.`)
  return value
}

function requiredSlide(value) {
  if (!Number.isInteger(value) || value < 1) throw new Error('slide must be an integer of 1 or more.')
  return value
}

function optionalPanel(value) {
  if (value == null) return undefined
  if (!Number.isInteger(value) || value < 1) throw new Error('panel must be an integer of 1 or more.')
  return value
}
