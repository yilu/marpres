import { randomBytes } from 'node:crypto'
import MarkdownIt from 'markdown-it'
import { maskFrontMatter } from '../engine/source-syntax.mjs'
import { mapSource, SourceError } from './source-store.mjs'

const DEFAULT_SLIDE_SIZE = Object.freeze({ width: 1280, height: 720 })

const parser = new MarkdownIt({ html: true })
const marker = 'marpres-comment'
const keys = ['id', 'x', 'y', 'objectId', 'text', 'resolved', 'reply']

const offsetsOf = source => {
  const offsets = [0]
  for (const line of source.split('\n')) offsets.push(offsets.at(-1) + line.length + 1)
  return offsets
}

function fail(message, code, status) {
  throw new SourceError(message, code, status)
}

function stored(comment) {
  return {
    id: comment.id,
    x: comment.x,
    y: comment.y,
    objectId: comment.objectId,
    text: comment.text,
    resolved: comment.resolved,
    reply: comment.reply
  }
}

function format(comment, eol) {
  return `<!-- ${marker}${eol}${JSON.stringify(stored(comment))}${eol}-->`
}

function checkText(value, label) {
  if (typeof value !== 'string' || value.length > 4000) fail(`${label} must be text of at most 4000 characters.`)
  if (value.includes('-->')) fail(`${label} cannot contain the HTML comment terminator -->.`)
  return value
}

function slideBounds() {
  return DEFAULT_SLIDE_SIZE
}

function normalize(data, { width, height } = DEFAULT_SLIDE_SIZE) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('A slide comment is not valid.')
  for (const key of Object.keys(data)) if (!keys.includes(key)) fail(`A slide comment has an unsupported field "${key}".`)
  for (const key of keys) if (!Object.hasOwn(data, key)) fail('A slide comment is missing a field.')
  if (typeof data.id !== 'string' || !/^c[0-9a-f]{8}$/.test(data.id)) fail('A slide comment has an invalid id.')
  for (const [key, bound] of [['x', width], ['y', height]]) {
    if (typeof data[key] !== 'number' || !Number.isFinite(data[key]) || data[key] < 0 || data[key] > bound) fail(`A slide comment ${key} must be from 0 to ${bound}.`)
  }
  if (data.objectId !== null && (typeof data.objectId !== 'string' || data.objectId.length > 80 || !/^[A-Za-z][\w-]*$/.test(data.objectId))) fail('A slide comment names an invalid object.')
  if (typeof data.resolved !== 'boolean') fail('A slide comment resolved flag must be true or false.')
  const text = checkText(data.text, 'A comment')
  if (!text.trim()) fail('A comment needs text.')
  const reply = data.reply === null ? null : checkText(data.reply, 'A reply')
  return {
    id: data.id,
    x: Number(data.x.toFixed(4)),
    y: Number(data.y.toFixed(4)),
    objectId: data.objectId,
    text: text.trim(),
    resolved: data.resolved,
    reply: reply === null || !reply.trim() ? null : reply.trim()
  }
}

function managedComments(source) {
  const slides = mapSource(source).slides
  const offsets = offsetsOf(source)
  const bounds = slideBounds()
  const ranges = []
  for (const token of parser.parse(maskFrontMatter(source), {})) {
    if (token.type !== 'html_block' || !token.map || !/^[ \t]*<!--/.test(token.content)) continue
    const start = offsets[token.map[0]]
    const end = Math.min(source.length, offsets[token.map[1]])
    for (const match of source.slice(start, end).matchAll(/<!--(?:[\s\S]*?-->|[\s\S]*$)/g)) {
      if (!match[0].startsWith(`<!-- ${marker}`)) continue
      const at = start + match.index
      const lineStart = source.lastIndexOf('\n', at - 1) + 1
      if (!/^[ \t]*$/.test(source.slice(lineStart, at))) continue
      const body = new RegExp(`^<!-- ${marker}\\r?\\n([\\s\\S]*?)\\r?\\n-->$`).exec(match[0])
      if (!body) fail('A slide comment is incomplete.')
      let data
      try { data = JSON.parse(body[1]) } catch { fail('A slide comment is not valid.') }
      const comment = normalize(data, bounds)
      const slide = slides.find(item => at >= offsets[item.startLine] && at < offsets[item.endLine])?.slide
      if (!slide) continue
      if (ranges.some(range => range.comment.id === comment.id)) fail(`Comment "${comment.id}" is duplicated.`)
      ranges.push({ slide, start: at, end: at + match[0].length, comment })
    }
  }
  return { slides, offsets, ranges }
}

export function readComments(source) {
  return managedComments(source).ranges.map(({ slide, comment }) => ({ slide, ...comment }))
}

function newId(source) {
  let taken = new Set()
  try { taken = new Set(readComments(source).map(comment => comment.id)) } catch { /* The source may be mid-edit. */ }
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = `c${randomBytes(4).toString('hex')}`
    if (!taken.has(id)) return id
  }
  fail('Could not choose a comment id.')
}

function insertAtSlideEnd(source, slide, block) {
  const { slides, offsets } = managedComments(source)
  const target = slides[slide - 1]
  if (!target) fail('Slide does not exist.')
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const position = Math.min(source.length, offsets[target.endLine])
  const before = source.slice(0, position)
  const after = source.slice(position)
  const spacing = before.endsWith(eol + eol) ? '' : before.endsWith(eol) ? eol : eol + eol
  return before + spacing + block + eol + eol + after
}

export function addComment(source, { slide, x, y, objectId = null, text }) {
  if (!Number.isInteger(slide) || slide < 1) fail('Choose a valid slide.')
  const comment = normalize({ id: newId(source), x, y, objectId, text, resolved: false, reply: null }, slideBounds())
  const { ranges } = managedComments(source)
  if (ranges.filter(range => range.slide === slide).length >= 100) fail('This slide already has 100 comments.')
  if (comment.objectId && !mapSource(source).objects.some(object => object.id === comment.objectId && object.slide === slide)) fail('That object is not on this slide.')
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const changed = insertAtSlideEnd(source, slide, format(comment, eol))
  if (!readComments(changed).some(item => item.id === comment.id)) fail('Close any unfinished code or HTML block before adding a comment.')
  return changed
}

export function updateComment(source, id, { action, reply } = {}) {
  const range = managedComments(source).ranges.find(item => item.comment.id === id)
  if (!range) fail(`Comment "${id}" not found.`, 'NOT_FOUND', 404)
  if (action === 'delete') return source.slice(0, range.start) + source.slice(range.end)
  const next = { ...range.comment }
  if (action === 'resolve') {
    next.resolved = true
    if (reply !== undefined) next.reply = reply === null ? null : checkText(reply, 'A reply')
    next.reply = next.reply && next.reply.trim() ? next.reply.trim() : null
  } else if (action === 'reopen') next.resolved = false
  else fail('Unsupported comment action.')
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  return source.slice(0, range.start) + format(next, eol) + source.slice(range.end)
}

export function applyComment(source, body) {
  if (!body || typeof body !== 'object') fail('Invalid comment request.')
  if (body.action === 'add') return addComment(source, body)
  if (body.action === 'delete' || body.action === 'resolve' || body.action === 'reopen') return updateComment(source, body.id, body)
  fail('Unsupported comment action.')
}

export function rewriteCopiedComments(chunk, idMap) {
  let ranges
  try { ranges = managedComments(chunk).ranges } catch { return chunk }
  let source = chunk
  for (const range of [...ranges].reverse()) {
    const next = { ...range.comment, id: newId(source) }
    if (next.objectId && idMap.has(next.objectId)) next.objectId = idMap.get(next.objectId)
    const eol = source.includes('\r\n') ? '\r\n' : '\n'
    source = source.slice(0, range.start) + format(next, eol) + source.slice(range.end)
  }
  return source
}

export function stripComments(source) {
  let ranges
  try { ranges = managedComments(source).ranges } catch { return source }
  for (const range of [...ranges].reverse()) source = source.slice(0, range.start) + source.slice(range.start, range.end).replace(/[^\r\n]/g, ' ') + source.slice(range.end)
  return source
}
