// Undo and redo menus: list the history so several steps can be undone or redone at once.
// Each menu opens from its arrow button or by right-clicking Undo or Redo, as in a browser's Back menu.
export function createHistoryMenu({ getHistory, onChoose }) {
  const menu = document.createElement('div')
  menu.id = 'history-menu'
  menu.className = 'history-menu'
  menu.setAttribute('role', 'menu')
  menu.hidden = true
  const list = document.createElement('div')
  list.className = 'history-menu-list'
  const footer = document.createElement('div')
  footer.className = 'history-menu-footer'
  menu.append(list, footer)
  document.body.append(menu)
  let open = null

  const verb = direction => direction === 'undo' ? 'Undo' : 'Redo'
  const summary = (direction, count) => `${verb(direction)} ${count} ${count === 1 ? 'change' : 'changes'}`

  function highlight(count) {
    for (const [index, item] of [...list.children].entries()) item.classList.toggle('is-in-range', index < count)
    footer.textContent = summary(open.direction, count)
  }

  function close({ focus = false } = {}) {
    if (!open) return
    const { toggle } = open
    open = null
    menu.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    if (focus) toggle.focus()
  }

  function show(direction, toggle, anchor = toggle) {
    const labels = getHistory()?.[direction] ?? []
    if (open?.direction === direction) { close(); return }
    close()
    if (!labels.length) return
    open = { direction, toggle }
    menu.setAttribute('aria-label', `${verb(direction)} history`)
    list.replaceChildren(...labels.map((label, index) => {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'history-menu-item'
      item.setAttribute('role', 'menuitem')
      item.dataset.steps = String(index + 1)
      item.textContent = label
      item.title = `${summary(direction, index + 1)}, back to before “${label}”`
      if (direction === 'redo') item.title = `${summary(direction, index + 1)}, through “${label}”`
      return item
    }))
    highlight(1)
    menu.hidden = false
    const rect = anchor.getBoundingClientRect()
    menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8))}px`
    menu.style.top = `${rect.bottom + 4}px`
    toggle.setAttribute('aria-expanded', 'true')
    list.firstElementChild.focus()
  }

  list.addEventListener('pointerover', event => {
    const item = event.target.closest('.history-menu-item')
    if (item) highlight(Number(item.dataset.steps))
  })
  list.addEventListener('focusin', event => {
    const item = event.target.closest('.history-menu-item')
    if (item) highlight(Number(item.dataset.steps))
  })
  list.addEventListener('click', event => {
    const item = event.target.closest('.history-menu-item')
    if (!item || !open) return
    const { direction } = open
    close({ focus: true })
    onChoose(direction, Number(item.dataset.steps))
  })
  menu.addEventListener('keydown', event => {
    const items = [...list.children], index = items.indexOf(document.activeElement)
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close({ focus: true }) }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      items[Math.max(0, Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus()
    } else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); (event.key === 'Home' ? items[0] : items.at(-1))?.focus() }
    else if (event.key === 'Tab') close()
  })
  document.addEventListener('pointerdown', event => {
    if (open && !menu.contains(event.target) && !open.toggle.contains(event.target)) close()
  })
  addEventListener('resize', () => close())
  addEventListener('blur', () => close())

  function attach(direction, button, toggle) {
    toggle.addEventListener('click', () => show(direction, toggle, button))
    button.addEventListener('contextmenu', event => {
      event.preventDefault()
      if (!button.disabled) show(direction, toggle, button)
    })
  }

  return { attach, close, get open() { return open?.direction ?? null } }
}
