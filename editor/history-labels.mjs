// Names for undo and redo entries, shown in the editor's history menus.
// A name is "what changed — which object", in words a person would use, never the object's ID.
const captionWidths = ['match', 'hug', 'fixed']
const shapeNames = { rect: 'rectangle', 'rounded-rect': 'rounded rectangle', 'double-arrow': 'double arrow' }
const caseNames = { none: 'normal case', upper: 'uppercase', lower: 'lowercase', title: 'title case', 'small-caps': 'small caps' }
const anchorName = anchor => anchor.replace(/^embed-/, 'inside ').replaceAll('-', ' ')
const onOff = value => value ? 'on' : 'off'
const px = value => `${value} px`

function plainText(markdown) {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/&nbsp;|&emsp;|&ensp;/g, ' ')
    .replace(/&[a-z]+;|<[^>]+>|\\$/gm, ' ')
    .replace(/[*_`~#>\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function quoted(text, length = 36) {
  if (text.length <= length) return `“${text}”`
  const space = text.slice(0, length + 1).lastIndexOf(' ')
  return `“${text.slice(0, space > length / 2 ? space : length).trimEnd()}…”`
}

export function objectName(object) {
  if (!object) return 'object'
  if (object.kind === 'figure') {
    const image = /!\[([^\]]*)\]\(([^)\s]*)/.exec(object.content)
    const alt = image?.[1]?.trim(), file = decodeURIComponent(image?.[2] ?? '').split(/[\\/]/).at(-1)
    return alt ? `image ${quoted(alt)}` : file ? `image ${file}` : 'image'
  }
  if (object.kind === 'shape') {
    const shape = object.options?.find(option => option.key === 'shape')?.value ?? 'rect'
    return shapeNames[shape] ?? shape.replaceAll('-', ' ')
  }
  const text = plainText(object.content ?? '')
  return text ? quoted(text) : object.kind === 'caption' ? 'caption' : 'text box'
}

// What one setting change is called; a few include the new value so entries can be told apart.
function settingName(key, value) {
  const removed = value === null || value === 'none'
  switch (key) {
    case 'line_height': return removed ? 'Reset line spacing' : `Line spacing ${value}`
    case 'font': return removed ? 'Reset font size' : `Font size ${px(value)}`
    case 'font_family': return removed ? 'Reset font' : `Font ${String(value).split(',')[0].trim()}`
    case 'bold': case 'italic': case 'underline': case 'strike': return `${{ bold: 'Bold', italic: 'Italic', underline: 'Underline', strike: 'Strikethrough' }[key]} ${onOff(value)}`
    case 'color': return removed ? 'Reset text colour' : 'Text colour'
    case 'align': return removed ? 'Reset alignment' : `Align ${value}`
    case 'valign': return removed ? 'Reset vertical alignment' : `Align ${value === 'center' ? 'middle' : value}`
    case 'letter_spacing': return removed ? 'Reset character spacing' : `Character spacing ${px(value)}`
    case 'space_before': case 'space_after': return 'Paragraph spacing'
    case 'caps': return removed ? 'Reset case' : caseNames[value] ? caseNames[value][0].toUpperCase() + caseNames[value].slice(1) : 'Case'
    case 'highlight': return removed ? 'Remove highlight' : 'Highlight'
    case 'padding': return 'Margins'
    case 'background': return removed ? 'Remove background' : 'Background colour'
    case 'background_opacity': return removed ? 'Reset background opacity' : `Background opacity ${value}%`
    case 'wrap': return `Wrap around ${onOff(value)}`
    case 'wrap_margin': return 'Wrap gap'
    case 'stage': return removed || value === 0 ? 'Show from the start' : `Reveal at stage ${value}`
    case 'layer': return 'Layer order'
    case 'rotate': return removed || value === 0 ? 'Reset rotation' : `Rotate ${value}°`
    case 'crop': return removed ? 'Reset crop' : 'Crop'
    case 'mask': return removed ? 'Remove mask' : `Mask ${shapeNames[value] ?? String(value).replaceAll('-', ' ')}`
    case 'border': return removed || value === 0 ? 'Remove border' : `Border ${px(value)}`
    case 'border_color': return removed ? 'Border colour from text' : 'Border colour'
    case 'shape': return `Shape ${shapeNames[value] ?? String(value).replaceAll('-', ' ')}`
    case 'stroke': return 'Line colour'
    case 'stroke_width': return `Line width ${px(value)}`
    case 'fill': return removed ? 'Remove fill' : 'Fill colour'
    case 'caption_for': return removed ? 'Unlink caption' : 'Link caption'
    case 'anchor': return `Caption ${anchorName(value ?? 'below-center')}`
    case 'caption_width': return `Caption width ${captionWidths.includes(value) ? value : ''}`.trim()
    case 'caption_inset': return 'Caption gap'
    case 'caption_rotate': return `Caption turns with image ${onOff(value)}`
    case 'position': return value === 'flow' ? 'Return to layout' : 'Free position'
    default: return null
  }
}

// A drag or crop writes several keys; the one that names the gesture wins.
const gestures = [
  [['mask'], patch => settingName('mask', patch.mask)],
  [['crop'], patch => settingName('crop', patch.crop)],
  [['caption_for'], patch => settingName('caption_for', patch.caption_for)],
  [['rotate'], patch => settingName('rotate', patch.rotate)],
  [['position'], patch => settingName('position', patch.position)],
  [['width', 'height'], () => 'Resize'],
  [['dx', 'dy'], () => 'Move'],
]

export function changeName(patch = {}) {
  const keys = Object.keys(patch)
  const gesture = gestures.find(([names]) => names.some(name => keys.includes(name)))
  if (gesture) return gesture[1](patch)
  const names = [...new Set(keys.map(key => settingName(key, patch[key])).filter(Boolean))]
  if (!names.length) return 'Edit'
  if (names.length > 2) return 'Format'
  return names.map((name, index) => index ? name[0].toLowerCase() + name.slice(1) : name).join(' and ')
}

const byId = (objects, id) => objects.find(object => object.id === id)

export function describeEdit(id, patch, objects = []) {
  return `${changeName(patch)} — ${objectName(byId(objects, id))}`
}

export function describeBatch(edits = [], objects = []) {
  if (edits.length === 1) return describeEdit(edits[0].id, edits[0].patch, objects)
  const names = new Set(edits.map(edit => changeName(edit.patch)))
  return `${names.size === 1 ? [...names][0] : 'Edit'} — ${edits.length} objects`
}

export function describeContent(id, objects = []) {
  return `Edit text — ${objectName(byId(objects, id))}`
}

export function describeDelete(id, objects = []) {
  return `Delete — ${objectName(byId(objects, id))}`
}

export function describeSlide({ action, slide, title } = {}, slides = []) {
  const named = slides[slide - 1]?.title
  const which = named && named !== 'Untitled slide' ? `slide ${slide} ${quoted(plainText(named))}` : `slide ${slide}`
  return {
    add: 'Add slide',
    duplicate: `Duplicate ${which}`,
    delete: `Delete ${which}`,
    'move-up': `Move ${which} up`,
    'move-down': `Move ${which} down`,
    rename: title ? `Rename slide ${slide} to ${quoted(plainText(title))}` : `Rename slide ${slide}`,
  }[action] ?? 'Change slides'
}

export function describeInsert({ kind, shape, caption_for } = {}, objects = []) {
  if (kind === 'box') return caption_for ? `Add caption — ${objectName(byId(objects, caption_for))}` : 'Add text box'
  return `Add ${shapeNames[shape] ?? (shape ?? 'shape').replaceAll('-', ' ')}`
}

export function describeComment({ action } = {}) {
  return { add: 'Add comment', delete: 'Delete comment', resolve: 'Resolve comment', reopen: 'Reopen comment' }[action] ?? 'Change comment'
}
