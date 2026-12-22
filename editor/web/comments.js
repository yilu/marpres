// Comment mode matches a click-to-pin review: nothing is stored until the comment has text.
export function createComments({ state, canMutate, mutate, currentSection, report, onLayout }) {
  const layer = document.createElement('div')
  layer.id = 'comment-layer'
  layer.hidden = true
  const form = document.createElement('form')
  form.id = 'comment-card'
  form.hidden = true
  form.setAttribute('role', 'dialog')
  form.setAttribute('aria-label', 'Comment')
  form.innerHTML = '<p id="comment-card-kicker"></p><p id="comment-card-text" hidden></p><p id="comment-card-reply" hidden></p><textarea id="comment-card-input" aria-label="Comment" placeholder="Add a comment…" rows="3"></textarea><div class="comment-card-actions"><button type="button" id="comment-cancel">Cancel</button><button type="submit" id="comment-post" class="primary">Comment</button><button type="button" id="comment-resolve" hidden>Resolve</button><button type="button" id="comment-reopen" hidden>Reopen</button><button type="button" id="comment-delete" class="quiet danger" hidden>Delete</button></div>'
  document.body.append(layer, form)
  const button = document.querySelector('#comment-mode')
  const label = document.querySelector('#comment-mode-label')
  const kicker = form.querySelector('#comment-card-kicker')
  const text = form.querySelector('#comment-card-text')
  const reply = form.querySelector('#comment-card-reply')
  const input = form.querySelector('#comment-card-input')
  const postButton = form.querySelector('#comment-post')
  const cancelButton = form.querySelector('#comment-cancel')
  const resolveButton = form.querySelector('#comment-resolve')
  const reopenButton = form.querySelector('#comment-reopen')
  const deleteButton = form.querySelector('#comment-delete')
  const round = value => Math.round(value * 10000) / 10000
  let draft = null
  let openId = null

  function comments() { return state.deck?.comments ?? [] }
  function slideSize() { return state.deck?.size ?? { width: 1280, height: 720 } }
  function slideNumber() { return Number(currentSection()?.dataset.sourceSlide ?? state.page + 1) }
  function pointOf(comment) {
    const rect = currentSection()?.getBoundingClientRect()
    if (!rect || rect.width < 1) return null
    const { width, height } = slideSize()
    return { x: rect.left + comment.x / width * rect.width, y: rect.top + comment.y / height * rect.height }
  }

  function hideCard() {
    form.hidden = true
    openId = null
  }

  function placeCard(comment) {
    const point = pointOf(comment)
    if (!point) return
    form.hidden = false
    const width = form.offsetWidth || 280
    const height = form.offsetHeight || 140
    let left = point.x + 18
    let top = point.y - 20
    if (left + width > window.innerWidth - 8) left = point.x - width - 18
    if (top + height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - height - 8)
    if (left < 8) left = 8
    if (top < 8) top = 8
    form.style.left = `${left}px`
    form.style.top = `${top}px`
  }

  function showDraft() {
    openId = null
    form.setAttribute('aria-label', 'Add a comment')
    kicker.textContent = draft.objectId ? `On ${draft.objectId}` : 'On the slide'
    text.hidden = true
    reply.hidden = true
    input.hidden = false
    input.value = draft.text
    postButton.hidden = false
    postButton.disabled = !draft.text.trim() || !canMutate()
    cancelButton.hidden = false
    cancelButton.textContent = 'Cancel'
    resolveButton.hidden = true
    reopenButton.hidden = true
    deleteButton.hidden = true
    placeCard(draft)
    if (document.activeElement !== input) input.focus()
  }

  function showExisting(comment) {
    draft = null
    openId = comment.id
    form.setAttribute('aria-label', 'Comment')
    kicker.textContent = comment.objectId ? `On ${comment.objectId}` : 'On the slide'
    text.hidden = false
    text.textContent = comment.text
    reply.hidden = !comment.reply
    reply.textContent = comment.reply ? `Reply: ${comment.reply}` : ''
    input.hidden = true
    postButton.hidden = true
    cancelButton.hidden = false
    cancelButton.textContent = 'Close'
    resolveButton.hidden = comment.resolved || !canMutate()
    reopenButton.hidden = !comment.resolved || !canMutate()
    deleteButton.hidden = !canMutate()
    placeCard(comment)
  }

  function discardDraft(announce) {
    const hadText = !!draft?.text.trim()
    draft = null
    hideCard()
    if (announce && hadText) report('Comment discarded')
    else if (announce) report('Comment cancelled')
  }

  function stop({ silent = false } = {}) {
    const hadText = !!draft?.text.trim()
    state.commenting = false
    document.body.classList.remove('commenting')
    draft = null
    hideCard()
    layer.hidden = true
    layer.replaceChildren()
    syncButton()
    if (!silent && hadText) report('Comment discarded')
    else if (!silent) report('Comment mode off')
  }

  function syncButton() {
    if (!button) return
    const blocked = state.busy || state.conflict || state.invalid || state.cropping || state.presenting || !state.deck || !!state.gesture || !!state.nudge
    button.disabled = blocked
    if ((state.presenting || state.conflict || state.invalid) && state.commenting) stop({ silent: true })
    const open = comments().filter(comment => !comment.resolved).length
    label.textContent = state.commenting ? 'Done' : open ? `Comment ${open}` : 'Comment'
    button.title = state.commenting ? 'Stop comment mode' : 'Turn on comment mode, then click the slide to comment'
    button.setAttribute('aria-pressed', state.commenting ? 'true' : 'false')
    button.setAttribute('aria-label', open && !state.commenting ? `Comment, ${open} open` : state.commenting ? 'Done commenting' : 'Comment')
  }

  function drawPins() {
    layer.hidden = !state.commenting
    if (!state.commenting) { layer.replaceChildren(); return }
    const slide = slideNumber()
    let number = 0
    const pins = comments().filter(comment => comment.slide === slide).map(comment => {
      const point = pointOf(comment)
      if (!point) return null
      const pin = document.createElement('button')
      pin.type = 'button'
      pin.className = comment.resolved ? 'comment-pin is-resolved' : 'comment-pin'
      pin.dataset.commentId = comment.id
      pin.style.left = `${point.x}px`
      pin.style.top = `${point.y}px`
      pin.textContent = comment.resolved ? '✓' : String(++number)
      pin.setAttribute('aria-label', `${comment.resolved ? 'Resolved comment' : `Comment ${pin.textContent}`}: ${comment.text}`)
      pin.classList.toggle('is-open', comment.id === openId)
      return pin
    }).filter(Boolean)
    layer.replaceChildren(...pins)
    if (draft?.slide === slide) placeCard(draft)
    else if (openId) {
      const comment = comments().find(item => item.id === openId && item.slide === slide)
      if (comment) placeCard(comment)
      else hideCard()
    }
  }

  function sync() {
    if (draft && draft.slide !== slideNumber()) {
      if (!draft.text.trim()) draft = null
      form.hidden = true
    }
    if (openId && !comments().some(comment => comment.id === openId)) hideCard()
    drawPins()
    syncButton()
    if (state.commenting && draft && draft.slide === slideNumber()) showDraft()
  }

  function begin(x, y, objectId) {
    if (draft?.text.trim()) {
      report('Post or cancel this comment first.')
      input.focus()
      return
    }
    draft = { slide: slideNumber(), x, y, objectId, text: '' }
    showDraft()
    report('Write a comment. Enter posts it. Escape cancels a blank one.')
  }

  async function post() {
    if (!draft || !input.value.trim() || !canMutate()) return
    const body = { action: 'add', slide: draft.slide, x: draft.x, y: draft.y, objectId: draft.objectId, text: input.value }
    const previous = draft
    draft = null
    hideCard()
    const result = await mutate('/api/comment', body, null, 'Comment added')
    if (!result) {
      draft = { ...previous, text: body.text }
      if (state.commenting && draft.slide === slideNumber()) showDraft()
    }
  }

  async function change(action, message) {
    const id = openId
    if (!id || !canMutate()) return
    hideCard()
    const result = await mutate('/api/comment', { action, id }, null, message)
    if (!result && state.commenting) {
      openId = id
      sync()
    }
  }

  button?.addEventListener('click', () => {
    if (button.disabled) return
    if (state.commenting) stop()
    else {
      state.commenting = true
      document.body.classList.add('commenting')
      sync()
      report('Comment mode. Click the slide to start a comment.')
    }
  })
  form.addEventListener('submit', event => { event.preventDefault(); post() })
  input.addEventListener('input', () => {
    if (!draft) return
    draft.text = input.value
    postButton.disabled = !input.value.trim()
  })
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || !event.shiftKey)) {
      event.preventDefault()
      if (input.value.trim()) post()
      else discardDraft(true)
    }
  })
  cancelButton.addEventListener('click', () => { if (draft) discardDraft(true); else hideCard() })
  resolveButton.addEventListener('click', () => change('resolve', 'Comment resolved'))
  reopenButton.addEventListener('click', () => change('reopen', 'Comment reopened'))
  deleteButton.addEventListener('click', () => change('delete', 'Comment deleted'))
  layer.addEventListener('pointerdown', event => {
    const pin = event.target.closest('.comment-pin')
    if (!pin || !state.commenting) return
    event.preventDefault()
    event.stopPropagation()
    if (draft?.text.trim()) { report('Post or cancel this comment first.'); input.focus(); return }
    const comment = comments().find(item => item.id === pin.dataset.commentId)
    if (comment) showExisting(comment)
  })
  document.querySelector('#workspace').addEventListener('scroll', () => { if (state.commenting) drawPins() }, { passive: true })
  if (onLayout) onLayout(() => { if (state.commenting) drawPins() })

  return {
    sync,
    syncButton,
    stop,
    place() { if (state.commenting) drawPins() },
    pointerDown(event) {
      if (!state.commenting || event.button !== 0 || state.busy || state.presenting || state.cropping) return false
      if (event.target.closest('#comment-card, #comment-mode, .comment-pin')) return false
      const section = currentSection()
      const rect = section?.getBoundingClientRect()
      if (!rect || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return false
      event.preventDefault()
      event.stopPropagation()
      const object = event.target.closest('[data-edit-id]')
      const { width, height } = slideSize()
      begin(round(Math.min(width, Math.max(0, (event.clientX - rect.left) / rect.width * width))), round(Math.min(height, Math.max(0, (event.clientY - rect.top) / rect.height * height))), object?.dataset.editId ?? null)
      return true
    },
    onKey(event) {
      if (!state.commenting || event.key !== 'Escape') return false
      event.preventDefault()
      event.stopPropagation()
      if (draft) discardDraft(true)
      else if (!form.hidden) hideCard()
      else stop()
      return true
    }
  }
}
