const recentKey = 'marpres.recentFonts'
const generic = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong'])
export const fontSizes = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96]

const familyNames = stack => String(stack ?? '').split(',').map(name => name.replace(/["']/g, '').trim()).filter(Boolean)
export const firstFamily = stack => familyNames(stack)[0] ?? ''
export const familyCSS = stack => familyNames(stack).map(name => generic.has(name.toLowerCase()) ? name.toLowerCase() : JSON.stringify(name)).join(', ')

// Publisher steps through its size list, then by tens above it.
export function nextFontSize(size, direction) {
  const value = Number(size)
  if (!Number.isFinite(value)) return null
  if (direction > 0) return Math.min(400, fontSizes.find(preset => preset > value + 1e-6) ?? Math.floor(value / 10) * 10 + 10)
  const below = fontSizes.filter(preset => preset < value - 1e-6).at(-1)
  return value > fontSizes.at(-1) + 1e-6 ? Math.max(fontSizes.at(-1), Math.ceil(value / 10) * 10 - 10) : below ?? Math.max(1, Math.ceil(value) - 1)
}

function readRecent() {
  try { return JSON.parse(localStorage.getItem(recentKey) ?? '[]').filter(value => typeof value === 'string').slice(0, 6) } catch { return [] }
}
function rememberRecent(value) {
  const recent = [value, ...readRecent().filter(item => item.toLowerCase() !== value.toLowerCase())].slice(0, 6)
  try { localStorage.setItem(recentKey, JSON.stringify(recent)) } catch {}
}

function popover(id, label) {
  const element = document.createElement('div')
  element.id = id
  element.className = 'text-menu'
  element.setAttribute('popover', 'auto')
  element.setAttribute('role', 'dialog')
  element.setAttribute('aria-label', label)
  document.body.append(element)
  return element
}
function place(element, opener) {
  const host = opener.closest('dialog[open]') ?? document.body
  if (element.parentElement !== host) host.append(element)
  element.showPopover()
  const rect = opener.getBoundingClientRect(), width = element.offsetWidth, height = element.offsetHeight
  const left = Math.max(8, Math.min(rect.left, innerWidth - width - 8))
  const top = rect.bottom + 4 + height <= innerHeight - 8 ? rect.bottom + 4 : Math.max(8, rect.top - height - 4)
  Object.assign(element.style, { left: `${left}px`, top: `${top}px` })
}
function commit(input, value) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

// One font list serves the toolbar and every text field bound to the font-families datalist.
export function createFontPicker({ getDeck, toolbarInput, toolbarButton }) {
  const picker = popover('font-picker', 'Choose font')
  picker.innerHTML = '<input class="font-search" type="search" placeholder="Search fonts or type a font name" aria-label="Search fonts" spellcheck="false" autocomplete="off"><div class="font-list" role="listbox" aria-label="Fonts"></div><p class="font-empty muted" hidden>No installed font matches. Press Enter to use the name as typed.</p>'
  const search = picker.querySelector('.font-search'), list = picker.querySelector('.font-list'), empty = picker.querySelector('.font-empty')
  const datalist = document.querySelector('#font-families')
  let installed = [], target, opener

  const loaded = fetch('/api/fonts').then(response => response.ok ? response.json() : { fonts: [] }).catch(() => ({ fonts: [] })).then(result => {
    installed = Array.isArray(result.fonts) ? result.fonts : []
    if (datalist && installed.length) datalist.replaceChildren(...installed.map(name => new Option(name, name)))
    return installed
  })

  function themeFonts() {
    const theme = getDeck()?.design?.theme ?? {}
    const entries = [['Body', theme.font_family], ['Headings', theme.title_font_family]]
    const seen = new Set()
    return entries.filter(([, stack]) => stack && !seen.has(stack) && seen.add(stack)).map(([role, stack]) => ({ value: stack, label: firstFamily(stack), note: role }))
  }
  function option({ value, label, note }) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'font-option'
    button.setAttribute('role', 'option')
    button.dataset.value = value
    button.title = value
    const name = document.createElement('span')
    name.textContent = label
    name.style.fontFamily = `${familyCSS(value)}, system-ui`
    button.append(name)
    if (note) { const tag = document.createElement('span'); tag.className = 'font-note'; tag.textContent = note; button.append(tag) }
    const current = target?.dataset.mixed === 'true' ? '' : target?.value ?? ''
    button.setAttribute('aria-selected', String(!!current && current.toLowerCase() === value.toLowerCase()))
    button.addEventListener('click', () => choose(value))
    return button
  }
  function section(title, items) {
    if (!items.length) return []
    const heading = document.createElement('div')
    heading.className = 'font-heading'
    heading.textContent = title
    return [heading, ...items.map(option)]
  }
  function renderList() {
    const query = search.value.trim().toLowerCase()
    const match = item => !query || item.label.toLowerCase().includes(query)
    const recent = readRecent().map(value => ({ value, label: firstFamily(value) }))
    list.replaceChildren(
      ...section('Theme fonts', themeFonts().filter(match)),
      ...section('Recently used', recent.filter(match)),
      ...section('All fonts', installed.map(name => ({ value: name, label: name })).filter(match))
    )
    empty.hidden = !!list.querySelector('.font-option')
    const options = [...list.querySelectorAll('.font-option')]
    const exact = options.find(option => option.querySelector('span').textContent.toLowerCase() === query)
    // A typed stack ("Name, serif") is applied as typed unless the person arrows to a font.
    const selected = query ? exact ?? (query.includes(',') ? null : options[0]) : list.querySelector('[aria-selected="true"]')
    activate(selected, !query)
  }
  function activate(button, scroll = true) {
    for (const item of list.querySelectorAll('.font-option.active')) item.classList.remove('active')
    if (!button) return
    button.classList.add('active')
    if (scroll) button.scrollIntoView({ block: 'nearest' })
  }
  function close(restoreFocus = true) {
    if (picker.matches(':popover-open')) picker.hidePopover()
    opener?.setAttribute('aria-expanded', 'false')
    if (restoreFocus) opener?.focus({ preventScroll: true })
  }
  function choose(value) {
    const stack = familyNames(value).join(', ')
    const field = target
    close()
    if (!field || field.disabled || !stack) return
    rememberRecent(stack)
    commit(field, stack)
    sync()
  }
  async function open(input, button = input) {
    if (input.disabled || button.disabled) return
    target = input
    opener = button
    search.value = ''
    place(picker, button)
    button.setAttribute('aria-expanded', 'true')
    renderList()
    search.focus({ preventScroll: true })
    if (!installed.length) { await loaded; if (picker.matches(':popover-open') && target === input) renderList() }
  }

  search.addEventListener('input', renderList)
  picker.addEventListener('keydown', event => {
    // Keep picker navigation from moving or deleting objects on the canvas.
    event.stopPropagation()
    const options = [...list.querySelectorAll('.font-option')], active = list.querySelector('.font-option.active')
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (active) choose(active.dataset.value)
      else if (search.value.trim()) choose(search.value)
      return
    }
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key]
    if (step === undefined || !options.length) return
    event.preventDefault()
    const index = active ? options.indexOf(active) : -1
    activate(options[Math.max(0, Math.min(options.length - 1, index < 0 && step < 0 ? options.length - 1 : index + step))])
  })
  picker.addEventListener('toggle', event => opener?.setAttribute('aria-expanded', String(event.newState === 'open')))
  window.addEventListener('resize', () => close(false))
  document.addEventListener('scroll', event => { if (!picker.contains(event.target)) close(false) }, true)

  for (const button of [toolbarButton]) {
    button.setAttribute('aria-haspopup', 'dialog')
    button.setAttribute('aria-controls', picker.id)
    button.setAttribute('aria-expanded', 'false')
  }
  toolbarButton.addEventListener('click', () => open(toolbarInput, toolbarButton))
  // Text fields that accept a font stack keep typing, and gain a browse button.
  function bindField(input) {
    if (input.dataset.fontBrowse) return
    input.dataset.fontBrowse = 'true'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'font-browse quiet'
    button.textContent = '▾'
    button.title = 'Browse fonts'
    button.setAttribute('aria-label', `Browse fonts for ${input.getAttribute('aria-label') ?? input.name}`)
    button.setAttribute('aria-haspopup', 'dialog')
    button.setAttribute('aria-controls', picker.id)
    input.after(button)
    button.addEventListener('click', () => open(input, button))
  }
  for (const input of document.querySelectorAll('input[list="font-families"]')) bindField(input)

  function sync() {
    const mixed = toolbarInput.dataset.mixed === 'true'
    const label = toolbarButton.querySelector('.font-picker-name')
    label.textContent = mixed ? 'Mixed' : firstFamily(toolbarInput.value) || 'Font'
    label.style.fontFamily = mixed || !toolbarInput.value ? '' : `${familyCSS(toolbarInput.value)}, system-ui`
    toolbarButton.title = mixed ? 'Font · mixed values' : `Font · ${toolbarInput.value}`
    toolbarButton.disabled = toolbarInput.disabled
    if (target?.disabled) close(false)
  }
  return { sync, open, loaded }
}

export function createSizeMenu({ input, button, values = fontSizes, id = 'font-size-menu', label = 'Font size presets', format = String }) {
  const menu = popover(id, label)
  menu.classList.add('size-menu')
  let opener
  function close(restoreFocus = true) {
    if (menu.matches(':popover-open')) menu.hidePopover()
    button.setAttribute('aria-expanded', 'false')
    if (restoreFocus) opener?.focus({ preventScroll: true })
  }
  function open() {
    if (input.disabled || button.disabled) return
    opener = button
    const current = Number(input.value)
    menu.replaceChildren(...values.map(size => {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'size-option'
      item.textContent = format(size)
      item.setAttribute('aria-pressed', String(input.dataset.mixed !== 'true' && Math.abs(current - size) < 1e-6))
      item.addEventListener('click', () => { close(); commit(input, String(size)) })
      return item
    }))
    place(menu, button)
    button.setAttribute('aria-expanded', 'true')
    const selected = menu.querySelector('[aria-pressed="true"]') ?? menu.querySelector('.size-option')
    selected.scrollIntoView({ block: 'center' })
    selected.focus({ preventScroll: true })
  }
  menu.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    const items = [...menu.querySelectorAll('.size-option')], index = items.indexOf(document.activeElement)
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    items[Math.max(0, Math.min(items.length - 1, index + step))]?.focus()
  })
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-controls', menu.id)
  button.setAttribute('aria-expanded', 'false')
  button.addEventListener('click', () => menu.matches(':popover-open') ? close() : open())
  window.addEventListener('resize', () => close(false))
  return { close }
}
