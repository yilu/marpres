// A crop/mask session lets the user resize the cutout window (blue handles)
// and the full underlying image (purple corner handles), or pan the image.
// All coordinates are slide pixels; the caller owns the single source mutation.
export function createCropEditor({ stage, getScale, rectOf, onActiveChange, onApply, onCancel }) {
  let session = null
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
  const rounded = value => Math.round(value * 10000) / 10000
  const directions = { nw: [-1, -1], n: [0, -1], ne: [1, -1], w: [-1, 0], e: [1, 0], sw: [-1, 1], s: [0, 1], se: [1, 1] }
  const corners = { nw: [-1, -1], ne: [1, -1], sw: [-1, 1], se: [1, 1] }

  function maskOutlineURI(maskSrc) {
    if (!maskSrc) return ''
    try {
      const prefix = 'data:image/svg+xml;charset=utf-8,'
      if (!maskSrc.startsWith(prefix)) return ''
      const svg = decodeURIComponent(maskSrc.slice(prefix.length))
      const stroked = svg.replace(/fill="[^"]*"\s+stroke="none"/g, 'fill="none" stroke="#2688d0" stroke-width="2" vector-effect="non-scaling-stroke"')
      return prefix + encodeURIComponent(stroked)
    } catch { return '' }
  }

  function draw() {
    if (!session) return
    const { window: win, image, ghost, imageFrame, viewport, visibleImage, handles, imageHandles } = session
    const scale = getScale()
    const handleSize = 10 / scale
    Object.assign(ghost.style, { left: `${image.left}px`, top: `${image.top}px`, width: `${image.width}px`, height: `${image.height}px` })
    Object.assign(imageFrame.style, { left: `${image.left}px`, top: `${image.top}px`, width: `${image.width}px`, height: `${image.height}px`, '--crop-handle-size': `${handleSize}px` })
    Object.assign(viewport.style, { left: `${win.left}px`, top: `${win.top}px`, width: `${win.width}px`, height: `${win.height}px` })
    Object.assign(visibleImage.style, { left: `${image.left - win.left}px`, top: `${image.top - win.top}px`, width: `${image.width}px`, height: `${image.height}px` })
    for (const [direction, handle] of handles) {
      const [x, y] = directions[direction]
      Object.assign(handle.style, { left: `${win.left + win.width * (x + 1) / 2}px`, top: `${win.top + win.height * (y + 1) / 2}px`, '--crop-handle-size': `${handleSize}px` })
    }
    const nudge = 13 / scale
    for (const [direction, handle] of imageHandles) {
      const [x, y] = corners[direction]
      let hx = image.left + image.width * (x + 1) / 2
      let hy = image.top + image.height * (y + 1) / 2
      const wx = win.left + win.width * (x + 1) / 2
      const wy = win.top + win.height * (y + 1) / 2
      // Nudge outward when an image corner coincides with a mask corner so both stay clickable.
      if (Math.hypot(hx - wx, hy - wy) < handleSize * 1.1) {
        hx += x * nudge
        hy += y * nudge
      }
      Object.assign(handle.style, { left: `${hx}px`, top: `${hy}px`, '--crop-handle-size': `${handleSize}px` })
    }
  }

  function close() {
    if (!session) return null
    const current = session
    session = null
    current.frame.style.visibility = current.visibility
    current.layer.remove()
    document.body.classList.remove('cropping')
    onActiveChange(false)
    return current
  }

  function cancel() {
    if (close()) onCancel?.()
  }

  async function apply() {
    if (!session || session.drag) return
    const current = close()
    const { window: win, image, object } = current
    const left = rounded(clamp((win.left - image.left) / image.width * 100, 0, 100))
    const top = rounded(clamp((win.top - image.top) / image.height * 100, 0, 100))
    const width = Math.min(rounded(win.width / image.width * 100), rounded(100 - left))
    const height = Math.min(rounded(win.height / image.height * 100), rounded(100 - top))
    const crop = [left, top, width, height]
    const changed = crop.some((value, index) => Math.abs(value - current.crop[index]) > .0001) || Math.abs(win.width - current.initialWindow.width) > .0001
    if (!changed) { onCancel?.(current.masked ? 'Mask and crop unchanged' : 'Crop is unchanged'); return }
    await onApply({ object, crop, width: rounded(win.width), rect: { ...win }, imageRatio: image.width / image.height })
  }

  function begin(object, frame = object) {
    if (session) return false
    const imageElement = frame.querySelector('img')
    if (!imageElement?.naturalWidth || !imageElement.naturalHeight) return false
    const options = JSON.parse(object.dataset.editOptions ?? '{}')
    const crop = options.crop ?? [0, 0, 100, 100]
    const mask = frame.dataset.mask || options.mask || ''
    const maskSrc = frame.dataset.maskSrc || ''
    const masked = !!(mask && maskSrc)
    const bounds = rectOf(frame)
    const width = bounds.width * 100 / crop[2]
    const height = width * imageElement.naturalHeight / imageElement.naturalWidth
    const fullImage = { left: bounds.left - width * crop[0] / 100, top: bounds.top - height * crop[1] / 100, width, height }
    const layer = document.createElement('div')
    layer.className = `crop-layer${masked ? ' is-masked' : ''}`
    layer.setAttribute('aria-label', masked ? 'Image mask and crop editor' : 'Image crop editor')

    const ghost = document.createElement('img')
    ghost.className = 'crop-ghost crop-image'
    ghost.src = imageElement.currentSrc || imageElement.src
    ghost.alt = ''
    ghost.draggable = false

    const imageFrame = document.createElement('div')
    imageFrame.className = 'crop-image-frame'
    imageFrame.setAttribute('aria-label', 'Full image bounds (drag to pan, drag purple corners to resize image)')

    const viewport = document.createElement('div')
    viewport.className = `crop-window${masked ? ' is-masked' : ''}`
    viewport.setAttribute('aria-label', masked ? 'Drag image inside mask' : 'Drag image inside crop window')

    const visibleImage = ghost.cloneNode()
    visibleImage.className = 'crop-visible-image crop-image'
    if (masked) {
      const clip = document.createElement('div')
      clip.className = 'crop-mask-clip'
      clip.style.webkitMaskImage = `url("${maskSrc}")`
      clip.style.maskImage = `url("${maskSrc}")`
      clip.append(visibleImage)
      viewport.append(clip)
      const outlineSrc = maskOutlineURI(maskSrc)
      if (outlineSrc) {
        const outline = document.createElement('img')
        outline.className = 'crop-mask-outline'
        outline.src = outlineSrc
        outline.alt = ''
        outline.draggable = false
        viewport.append(outline)
      }
    } else {
      viewport.append(visibleImage)
    }

    layer.append(ghost, imageFrame, viewport)

    const imageHandles = Object.keys(corners).map(direction => {
      const handle = document.createElement('div')
      handle.className = `crop-image-handle crop-handle-${direction}`
      handle.dataset.imageHandle = direction
      handle.title = 'Resize image'
      handle.setAttribute('aria-label', `Resize image ${direction}`)
      layer.append(handle)
      return [direction, handle]
    })

    const handles = Object.keys(directions).map(direction => {
      const handle = document.createElement('div')
      handle.className = `crop-handle crop-handle-${direction}`
      handle.dataset.cropHandle = direction
      handle.title = masked ? 'Resize mask (Shift locks ratio)' : 'Resize crop (Shift locks ratio)'
      handle.setAttribute('aria-label', `Resize ${masked ? 'mask' : 'crop'} ${direction}`)
      layer.append(handle)
      return [direction, handle]
    })

    session = { object, frame, crop, masked, layer, ghost, imageFrame, viewport, visibleImage, handles, imageHandles, window: { ...bounds }, initialWindow: { ...bounds }, image: fullImage, visibility: frame.style.visibility, drag: null }
    frame.style.visibility = 'hidden'
    stage.append(layer)
    document.body.classList.add('cropping')
    draw()
    onActiveChange(true)

    layer.addEventListener('pointerdown', event => {
      if (event.button !== 0 || session?.drag) return
      const cropHandle = event.target.closest('[data-crop-handle]')
      const imageHandle = event.target.closest('[data-image-handle]')
      if (!cropHandle && !imageHandle && !event.target.closest('.crop-window, .crop-image-frame')) return
      event.preventDefault()
      event.stopPropagation()
      session.drag = {
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        mode: cropHandle ? 'window' : imageHandle ? 'image' : 'pan',
        direction: cropHandle?.dataset.cropHandle || imageHandle?.dataset.imageHandle || null,
        window: { ...session.window },
        image: { ...session.image }
      }
      layer.setPointerCapture(event.pointerId)
      layer.classList.add('crop-dragging')
    })

    layer.addEventListener('pointermove', event => {
      const drag = session?.drag
      if (!drag || event.pointerId !== drag.pointer) return
      const dx = (event.clientX - drag.x) / getScale()
      const dy = (event.clientY - drag.y) / getScale()
      if (drag.mode === 'pan') {
        session.image.left = clamp(drag.image.left + dx, drag.window.left + drag.window.width - drag.image.width, drag.window.left)
        session.image.top = clamp(drag.image.top + dy, drag.window.top + drag.window.height - drag.image.height, drag.window.top)
      } else if (drag.mode === 'window') {
        const [x, y] = directions[drag.direction]
        let { left, top } = drag.window
        let right = left + drag.window.width
        let bottom = top + drag.window.height
        if (x < 0) left = clamp(left + dx, drag.image.left, right - 1)
        if (x > 0) right = clamp(right + dx, left + 1, drag.image.left + drag.image.width)
        if (y < 0) top = clamp(top + dy, drag.image.top, bottom - 1)
        if (y > 0) bottom = clamp(bottom + dy, top + 1, drag.image.top + drag.image.height)
        if (event.shiftKey && x !== 0 && y !== 0) {
          const ratio = drag.window.width / drag.window.height
          const ax = x < 0 ? drag.window.left + drag.window.width : drag.window.left
          const ay = y < 0 ? drag.window.top + drag.window.height : drag.window.top
          const maxW = x < 0 ? ax - drag.image.left : drag.image.left + drag.image.width - ax
          const maxH = y < 0 ? ay - drag.image.top : drag.image.top + drag.image.height - ay
          let w = right - left, h = bottom - top
          if (w / h > ratio) w = h * ratio
          else h = w / ratio
          const fit = Math.min(1, maxW / w, maxH / h)
          w = Math.max(1, w * fit)
          h = Math.max(1, h * fit)
          left = x < 0 ? ax - w : ax
          right = left + w
          top = y < 0 ? ay - h : ay
          bottom = top + h
        }
        session.window = { left, top, width: right - left, height: bottom - top }
      } else if (drag.mode === 'image') {
        const [x, y] = corners[drag.direction]
        const ax = x < 0 ? drag.image.left + drag.image.width : drag.image.left
        const ay = y < 0 ? drag.image.top + drag.image.height : drag.image.top
        const scaleX = (drag.image.width + x * dx) / drag.image.width
        const scaleY = (drag.image.height + y * dy) / drag.image.height
        const chosen = Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY
        const minW = x < 0 ? ax - drag.window.left : drag.window.left + drag.window.width - ax
        const minH = y < 0 ? ay - drag.window.top : drag.window.top + drag.window.height - ay
        const minScale = Math.max(minW / drag.image.width, minH / drag.image.height, 0.05)
        const maxScale = 20000 / Math.max(drag.image.width, drag.image.height)
        const finalScale = clamp(chosen, minScale, Math.max(minScale, maxScale))
        const w = drag.image.width * finalScale
        const h = drag.image.height * finalScale
        session.image = { left: x < 0 ? ax - w : ax, top: y < 0 ? ay - h : ay, width: w, height: h }
      }
      draw()
    })

    const stopDrag = event => {
      if (event.pointerId !== session?.drag?.pointer) return
      session.drag = null
      layer.classList.remove('crop-dragging')
      if (layer.hasPointerCapture(event.pointerId)) layer.releasePointerCapture(event.pointerId)
    }
    layer.addEventListener('pointerup', stopDrag)
    layer.addEventListener('pointercancel', stopDrag)
    return true
  }

  document.addEventListener('keydown', event => {
    if (!session) return
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.key === 'Escape') cancel()
      else apply()
    }
  }, true)

  return { begin, cancel, apply, refresh: draw, get active() { return !!session }, get masked() { return !!session?.masked } }
}
