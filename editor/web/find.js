// Find text across every slide of the deck, with previous and next like a browser's find bar.
// Matches are painted with CSS highlights, so the slide markup is never changed.
const blockSelector = 'span.marpres-wrap-seg, p, li, h1, h2, h3, h4, h5, h6, td, th, figcaption, pre, blockquote, header, footer, [data-edit-id], section'
const skipSelector = 'mjx-container, style, script, .sr-only'

export function createFind({ deck, workspace, toggle, slides, getPage, showPage, revealStage }) {
  const bar = document.createElement('div')
  bar.id = 'find-bar'
  bar.className = 'find-bar'
  bar.setAttribute('role', 'search')
  bar.hidden = true
  bar.innerHTML = '<input id="find-input" type="search" placeholder="Find in slides" aria-label="Find in slides" spellcheck="false" autocomplete="off"><span id="find-count" role="status" aria-live="polite"></span><button id="find-previous" type="button" class="icon-button" title="Previous match · Shift+Enter" aria-label="Previous match"><svg class="icon"><use href="#i-up"/></svg></button><button id="find-next" type="button" class="icon-button" title="Next match · Enter" aria-label="Next match"><svg class="icon"><use href="#i-down"/></svg></button><button id="find-close" type="button" class="icon-button" title="Close · Escape" aria-label="Close find"><svg class="icon"><use href="#i-close"/></svg></button>'
  document.body.append(bar)
  const input = bar.querySelector('#find-input'), count = bar.querySelector('#find-count')
  const highlights = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight === 'function'
  let matches = [], current = -1, pendingRefresh = 0

  function pattern() {
    const text = input.value
    if (!text.trim()) return null
    const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
    return new RegExp(escaped, 'gi')
  }

  // One string per slide. Blocks are joined by a character no search can match, so a phrase
  // never runs across unrelated text, while the lines of one wrapped paragraph join with a space.
  function slideText(slide) {
    const pieces = [], walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT)
    let text = '', previousBlock = null
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement
      if (!node.data || !parent || parent.closest(skipSelector)) continue
      const block = parent.closest(blockSelector)
      if (previousBlock && block !== previousBlock) text += block?.matches('span.marpres-wrap-seg') && previousBlock.matches('span.marpres-wrap-seg') ? ' ' : '\u0000'
      previousBlock = block
      pieces.push({ node, start: text.length })
      text += node.data
    }
    return { text, pieces }
  }

  function position(pieces, offset, end) {
    let low = 0, high = pieces.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (pieces[middle].start < offset || (!end && pieces[middle].start === offset)) low = middle
      else high = middle - 1
    }
    const piece = pieces[low]
    return [piece.node, Math.max(0, Math.min(piece.node.data.length, offset - piece.start))]
  }

  function search() {
    const expression = pattern()
    matches = []
    if (!expression || bar.hidden) return
    slides().forEach((slide, index) => {
      const { text, pieces } = slideText(slide)
      if (!pieces.length) return
      let ordinal = 0
      for (const found of text.matchAll(expression)) {
        if (!found[0].length) continue
        const range = document.createRange()
        range.setStart(...position(pieces, found.index, false))
        range.setEnd(...position(pieces, found.index + found[0].length, true))
        matches.push({ slide: index, ordinal: ordinal++, range })
      }
    })
  }

  function paint() {
    if (highlights) {
      CSS.highlights.delete('marpres-find')
      CSS.highlights.delete('marpres-find-current')
      if (!bar.hidden && matches.length) {
        CSS.highlights.set('marpres-find', new Highlight(...matches.map(match => match.range)))
        if (matches[current]) CSS.highlights.set('marpres-find-current', new Highlight(matches[current].range))
      }
    }
    const searching = !!pattern()
    count.textContent = !searching ? '' : matches.length ? `${current + 1} of ${matches.length}` : 'No results'
    bar.classList.toggle('no-results', searching && !matches.length)
    bar.querySelector('#find-previous').disabled = bar.querySelector('#find-next').disabled = matches.length === 0
  }

  // Re-find after the deck redraws, keeping the same match current.
  function refresh() {
    const keep = matches[current]
    search()
    current = keep ? matches.findIndex(match => match.slide === keep.slide && match.ordinal === keep.ordinal) : -1
    if (current < 0 && matches.length) current = Math.max(0, matches.findIndex(match => match.slide >= getPage()))
    paint()
  }

  function scrollTo(range) {
    const rect = range.getBoundingClientRect(), view = workspace.getBoundingClientRect()
    if (!rect.width && !rect.height) return
    if (rect.top < view.top || rect.bottom > view.bottom) workspace.scrollTop += rect.top - view.top - (view.height - rect.height) / 2
    if (rect.left < view.left || rect.right > view.right) workspace.scrollLeft += rect.left - view.left - (view.width - rect.width) / 2
  }

  function go(index) {
    if (!matches.length) { current = -1; paint(); return }
    current = (index + matches.length) % matches.length
    const { slide, ordinal } = matches[current]
    if (slide !== getPage()) showPage(slide)
    search()
    current = Math.max(0, matches.findIndex(match => match.slide === slide && match.ordinal === ordinal))
    if (matches[current]?.range.startContainer.parentElement?.closest('.stage-hidden')) {
      revealStage()
      search()
      current = Math.max(0, matches.findIndex(match => match.slide === slide && match.ordinal === ordinal))
    }
    paint()
    if (matches[current]) scrollTo(matches[current].range)
  }

  function step(direction) {
    if (bar.hidden) { open(); return }
    if (!matches.length) refresh()
    go(current < 0 ? (direction > 0 ? 0 : matches.length - 1) : current + direction)
  }

  function place() {
    const rect = toggle.getBoundingClientRect()
    bar.style.top = `${rect.bottom + 6}px`
    bar.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - bar.offsetWidth - 8))}px`
  }

  function open() {
    bar.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    place()
    input.focus()
    input.select()
    if (pattern()) { refresh(); if (matches[current]) go(current) }
    else paint()
  }

  function close() {
    if (bar.hidden) return
    bar.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    matches = []
    current = -1
    paint()
  }

  input.addEventListener('input', () => {
    search()
    current = -1
    if (!matches.length) { paint(); return }
    go(Math.max(0, matches.findIndex(match => match.slide >= getPage())))
  })
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); toggle.focus() }
  })
  bar.querySelector('#find-previous').addEventListener('click', () => step(-1))
  bar.querySelector('#find-next').addEventListener('click', () => step(1))
  bar.querySelector('#find-close').addEventListener('click', () => { close(); toggle.focus() })
  toggle.addEventListener('click', () => bar.hidden ? open() : close())
  addEventListener('resize', () => { if (!bar.hidden) place() })
  new MutationObserver(() => {
    if (bar.hidden || !pattern() || pendingRefresh) return
    pendingRefresh = requestAnimationFrame(() => { pendingRefresh = 0; refresh() })
  }).observe(deck, { childList: true, subtree: true, characterData: true })

  return { open, close, step, get isOpen() { return !bar.hidden } }
}
