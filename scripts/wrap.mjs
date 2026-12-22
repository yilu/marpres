// Self-contained tight text wrapping around visible pixels of overlapping images and shapes.
// Serialized via .toString() into exported HTML, so keep all helpers inside createWrapLayout.
export function createWrapLayout() {
  const originals = new WeakMap()
  const generations = new WeakMap()
  const svgCache = new Map()
  const measureCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null
  const measureCtx = measureCanvas ? measureCanvas.getContext('2d') : null

  const styleOf = el => (el?.ownerDocument?.defaultView || window).getComputedStyle(el)

  function parseTransformAngle(el, stopAt) {
    let angle = 0
    for (let node = el; node && node !== stopAt; node = node.parentElement) {
      const t = styleOf(node).transform
      if (!t || t === 'none') continue
      const m = /^matrix\(([^)]+)\)$/.exec(t)
      if (m) {
        const [a, b] = m[1].split(',').map(Number)
        angle += Math.atan2(b, a)
      }
    }
    return angle
  }

  function uriToImage(uri, onLoad) {
    let entry = svgCache.get(uri)
    if (entry) {
      if (!entry.ready && !entry.failed && onLoad) entry.waiters.push(onLoad)
      return entry
    }
    const img = new Image()
    entry = { img, ready: false, failed: false, waiters: onLoad ? [onLoad] : [] }
    svgCache.set(uri, entry)
    const finish = ok => {
      entry.ready = ok
      entry.failed = !ok
      const list = entry.waiters.splice(0)
      for (const fn of list) fn()
    }
    img.onload = () => finish(true)
    img.onerror = () => finish(false)
    img.src = uri
    if (img.complete && img.naturalWidth > 0) finish(true)
    return entry
  }

  function svgToImage(svg, onLoad) {
    const clone = svg.cloneNode(true)
    if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    const markup = new XMLSerializer().serializeToString(clone)
    return uriToImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup), onLoad)
  }

  function ensureOriginal(box) {
    if (!originals.has(box)) {
      originals.set(box, box.innerHTML)
    }
  }

  function restoreBox(box) {
    if (box.dataset.wrapApplied !== 'true') return
    if (originals.has(box)) box.innerHTML = originals.get(box)
    delete box.dataset.wrapApplied
    delete box.dataset.wrapText
  }

  function restoreSlide(root) {
    if (!root) return
    for (const box of root.querySelectorAll('[data-wrap-applied="true"]')) restoreBox(box)
  }

  function sectionMetrics(section) {
    const rect = section.getBoundingClientRect()
    const w = section.offsetWidth || 1280
    const h = section.offsetHeight || 720
    if (rect.width < 1 || rect.height < 1) return null
    return { rect, w, h, sx: rect.width / w, sy: rect.height / h }
  }

  function toSectionRect(el, sec) {
    const r = el.getBoundingClientRect()
    return {
      left: (r.left - sec.rect.left) / sec.sx,
      top: (r.top - sec.rect.top) / sec.sy,
      right: (r.right - sec.rect.left) / sec.sx,
      bottom: (r.bottom - sec.rect.top) / sec.sy,
      width: r.width / sec.sx,
      height: r.height / sec.sy
    }
  }

  function dilateMask(src, cw, ch, r) {
    if (r <= 0) return src
    const horiz = new Uint8Array(cw * ch)
    for (let y = 0; y < ch; y++) {
      const row = y * cw
      let count = 0
      const endInit = Math.min(cw - 1, r)
      for (let x = 0; x <= endInit; x++) count += src[row + x]
      for (let x = 0; x < cw; x++) {
        if (count > 0) horiz[row + x] = 1
        const add = x + r + 1
        if (add < cw) count += src[row + add]
        const rem = x - r
        if (rem >= 0) count -= src[row + rem]
      }
    }
    const out = new Uint8Array(cw * ch)
    for (let x = 0; x < cw; x++) {
      let count = 0
      const endInit = Math.min(ch - 1, r)
      for (let y = 0; y <= endInit; y++) count += horiz[y * cw + x]
      for (let y = 0; y < ch; y++) {
        if (count > 0) out[y * cw + x] = 1
        const add = y + r + 1
        if (add < ch) count += horiz[add * cw + x]
        const rem = y - r
        if (rem >= 0) count -= horiz[rem * cw + x]
      }
    }
    return out
  }

  function buildObstacleMask(box, boxInfo, obstacles, margin, sec, onPending) {
    const { bw, maskH, cx, cy, angle } = boxInfo
    const scale = bw * maskH <= 262144 ? 1 : 0.5
    const cw = Math.max(1, Math.ceil(bw * scale))
    const ch = Math.max(1, Math.ceil(maskH * scale))
    const canvas = document.createElement('canvas')
    canvas.width = cw
    canvas.height = ch
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null

    const applyBoxTransform = c => {
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.scale(scale, scale)
      c.translate(bw / 2, boxInfo.bh / 2)
      if (angle) c.rotate(-angle)
      c.translate(-cx, -cy)
    }

    const drawSingle = (c, obs, fallbackOnly) => {
      const r = toSectionRect(obs, sec)
      const ocx = (r.left + r.right) / 2
      const ocy = (r.top + r.bottom) / 2
      const oAngle = parseTransformAngle(obs, sec.el)
      const ow = obs.offsetWidth || r.width
      const oh = obs.offsetHeight || r.height
      if (ow < 0.5 || oh < 0.5) return
      c.save()
      c.translate(ocx, ocy)
      if (oAngle) c.rotate(oAngle)
      c.translate(-ow / 2, -oh / 2)
      c.beginPath()
      c.rect(0, 0, ow, oh)
      c.clip()

      const applyMask = () => {
        const maskSrc = obs.dataset.maskSrc
        if (!maskSrc) return
        let resolveMask
        const entry = uriToImage(maskSrc, () => resolveMask?.())
        if (!entry.ready && !entry.failed) {
          onPending(new Promise(resolve => { resolveMask = resolve }))
          return
        }
        if (entry.ready) {
          c.globalCompositeOperation = 'destination-in'
          c.drawImage(entry.img, 0, 0, ow, oh)
          c.globalCompositeOperation = 'source-over'
        }
      }

      if (fallbackOnly || obs.classList.contains('has-border')) {
        c.fillStyle = '#000'
        c.fillRect(0, 0, ow, oh)
        applyMask()
        c.restore()
        return
      }

      if (obs.classList.contains('figure-frame')) {
        const img = obs.querySelector('img')
        if (!img || !img.complete || !img.naturalWidth) {
          if (img && !img.complete) {
            onPending(new Promise(resolve => {
              img.addEventListener('load', resolve, { once: true })
              img.addEventListener('error', resolve, { once: true })
            }))
          }
          c.fillStyle = '#000'
          c.fillRect(0, 0, ow, oh)
        } else {
          let crop = [0, 0, 100, 100]
          try {
            const opts = JSON.parse(obs.dataset.editOptions || obs.closest('.caption-group')?.dataset.editOptions || '{}')
            if (Array.isArray(opts.crop) && opts.crop.length === 4) crop = opts.crop
          } catch {}
          const nw = img.naturalWidth, nh = img.naturalHeight
          const sx = (crop[0] / 100) * nw, sy = (crop[1] / 100) * nh
          const sw = (crop[2] / 100) * nw, sh = (crop[3] / 100) * nh
          c.drawImage(img, sx, sy, sw, sh, 0, 0, ow, oh)
        }
        applyMask()
      } else if (obs.tagName === 'IMG') {
        if (!obs.complete || !obs.naturalWidth) {
          if (!obs.complete) {
            onPending(new Promise(resolve => {
              obs.addEventListener('load', resolve, { once: true })
              obs.addEventListener('error', resolve, { once: true })
            }))
          }
          c.fillStyle = '#000'
          c.fillRect(0, 0, ow, oh)
        } else {
          c.drawImage(obs, 0, 0, ow, oh)
        }
      } else if (obs.classList.contains('shape-frame')) {
        const svg = obs.querySelector('svg')
        if (!svg) {
          c.restore()
          return
        }
        let resolveSvg
        const entry = svgToImage(svg, () => resolveSvg?.())
        if (!entry.ready && !entry.failed) {
          onPending(new Promise(resolve => { resolveSvg = resolve }))
        }
        if (entry.ready) {
          c.drawImage(entry.img, 0, 0, ow, oh)
        } else if (entry.failed) {
          c.fillStyle = '#000'
          c.fillRect(0, 0, ow, oh)
        } else {
          // While decoding SVG, draw bounding box once; onload immediately re-wraps tightly.
          c.fillStyle = '#000'
          c.fillRect(0, 0, ow, oh)
        }
      }
      c.restore()
    }

    const combined = new Uint8Array(cw * ch)
    for (const obs of obstacles) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, cw, ch)
      applyBoxTransform(ctx)
      let data = null
      try {
        drawSingle(ctx, obs, false)
        data = ctx.getImageData(0, 0, cw, ch).data
      } catch {
        // Cross-origin image tainted the canvas; fall back to a fresh canvas and solid bounding box.
        const fb = document.createElement('canvas')
        fb.width = cw
        fb.height = ch
        const fctx = fb.getContext('2d', { willReadFrequently: true })
        if (fctx) {
          applyBoxTransform(fctx)
          drawSingle(fctx, obs, true)
          data = fctx.getImageData(0, 0, cw, ch).data
        }
      }
      if (!data) continue
      for (let i = 0, p = 3; i < combined.length; i++, p += 4) {
        if (data[p] > 10) combined[i] = 1
      }
    }

    const r = Math.ceil(Math.max(0, margin) * scale)
    const dilated = dilateMask(combined, cw, ch, r)
    let lowestY = 0
    for (let y = ch - 1; y >= 0; y--) {
      const row = y * cw
      let found = false
      for (let x = 0; x < cw; x++) {
        if (dilated[row + x]) { found = true; break }
      }
      if (found) { lowestY = (y + 1) / scale; break }
    }
    if (lowestY <= 0) return null
    return { data: dilated, cw, ch, scale, lowestY }
  }

  function openIntervals(mask, y0, y1, left, right, minWidth) {
    if (!mask || y0 >= mask.lowestY) {
      return right - left >= 1 ? [[left, right]] : []
    }
    const { data, cw, ch, scale } = mask
    const ry0 = Math.max(0, Math.floor(y0 * scale))
    const ry1 = Math.min(ch, Math.ceil(y1 * scale))
    if (ry0 >= ry1) return [[left, right]]
    const rx0 = Math.max(0, Math.floor(left * scale))
    const rx1 = Math.min(cw, Math.ceil(right * scale))
    const intervals = []
    let runStart = -1
    for (let x = rx0; x < rx1; x++) {
      let blocked = false
      for (let y = ry0; y < ry1; y++) {
        if (data[y * cw + x]) { blocked = true; break }
      }
      if (!blocked) {
        if (runStart === -1) runStart = x
      } else if (runStart !== -1) {
        const a = Math.max(left, runStart / scale)
        const b = Math.min(right, x / scale)
        if (b - a >= minWidth) intervals.push([a, b])
        runStart = -1
      }
    }
    if (runStart !== -1) {
      const a = Math.max(left, runStart / scale)
      const b = Math.min(right, rx1 / scale)
      if (b - a >= minWidth) intervals.push([a, b])
    }
    return intervals
  }

  function measureTextWidth(text, font, letterSpacing) {
    if (!text) return 0
    if (!measureCtx) return text.length * 8
    measureCtx.font = font
    if ('letterSpacing' in measureCtx) measureCtx.letterSpacing = letterSpacing || '0px'
    return measureCtx.measureText(text).width
  }

  function fontString(cs) {
    return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  }

  function cloneShell(el) {
    const copy = el.cloneNode(false)
    copy.removeAttribute('id')
    return copy
  }

  function collectInlineTokens(root, wrappers, out) {
    for (const child of root.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const raw = child.textContent.replace(/[\r\n]+/g, ' ')
        if (!raw) continue
        const parentEl = root.nodeType === Node.ELEMENT_NODE ? root : root.parentElement
        const cs = styleOf(parentEl)
        const font = fontString(cs)
        const ls = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing
        const parts = raw.split(/(\s+)/)
        for (const part of parts) {
          if (!part) continue
          const space = /^\s+$/.test(part)
          const text = space ? ' ' : part
          out.push({
            type: space ? 'space' : 'word',
            text,
            width: measureTextWidth(text, font, ls),
            wrappers: wrappers.slice()
          })
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName
        if (tag === 'BR') {
          out.push({ type: 'br' })
        } else if (tag === 'IMG' || tag === 'SVG' || tag === 'MJX-CONTAINER' || tag === 'KBD') {
          const r = child.getBoundingClientRect()
          out.push({
            type: 'atom',
            node: child.cloneNode(true),
            width: child.offsetWidth || r.width || 16,
            height: child.offsetHeight || r.height || 16,
            wrappers: wrappers.slice()
          })
        } else {
          const cs = styleOf(child)
          const padL = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0)
          const padR = (parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderRightWidth) || 0)
          const start = out.length
          wrappers.push(child)
          collectInlineTokens(child, wrappers, out)
          wrappers.pop()
          if (padL && out.length > start) out[start].width += padL
          if (padR && out.length > start) out[out.length - 1].width += padR
        }
      }
    }
  }

  function appendTokens(container, tokens) {
    let openSources = []
    let openClones = []
    for (const tok of tokens) {
      const ws = tok.wrappers || []
      let common = 0
      while (common < openSources.length && common < ws.length && openSources[common] === ws[common]) common++
      openSources.length = common
      openClones.length = common
      let host = common > 0 ? openClones[common - 1] : container
      for (let i = common; i < ws.length; i++) {
        const c = cloneShell(ws[i])
        host.append(c)
        openSources.push(ws[i])
        openClones.push(c)
        host = c
      }
      if (tok.type === 'atom') host.append(tok.node.cloneNode(true))
      else host.append(document.createTextNode(tok.text))
    }
  }

  function extractBlocks(box) {
    const blocks = []
    const textTags = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI'])
    for (const child of box.children) {
      if (child.tagName === 'UL' || child.tagName === 'OL') {
        const listCs = styleOf(child)
        const listMt = parseFloat(listCs.marginTop) || 0
        const listMb = parseFloat(listCs.marginBottom) || 0
        const listPadL = parseFloat(listCs.paddingLeft) || 24
        const ordered = child.tagName === 'OL'
        let idx = Number(child.getAttribute('start') || 1)
        const items = [...child.children].filter(el => el.tagName === 'LI')
        items.forEach((li, n) => {
          const cs = styleOf(li)
          const fs = parseFloat(cs.fontSize) || 16
          const lh = cs.lineHeight === 'normal' ? fs * 1.25 : parseFloat(cs.lineHeight) || fs * 1.25
          const tokens = []
          collectInlineTokens(li, [], tokens)
          blocks.push({
            kind: 'text',
            tag: 'li',
            tokens,
            font: fontString(cs),
            fontSize: fs,
            lineHeight: lh,
            color: cs.color,
            textAlign: cs.textAlign,
            letterSpacing: cs.letterSpacing,
            marginTop: (n === 0 ? listMt : 0) + (parseFloat(cs.marginTop) || 0),
            marginBottom: (parseFloat(cs.marginBottom) || 0) + (n === items.length - 1 ? listMb : 0),
            indent: listPadL,
            marker: ordered ? `${idx++}.` : '•'
          })
        })
      } else if (textTags.has(child.tagName)) {
        const cs = styleOf(child)
        const fs = parseFloat(cs.fontSize) || 16
        const lh = cs.lineHeight === 'normal' ? fs * 1.25 : parseFloat(cs.lineHeight) || fs * 1.25
        const tokens = []
        collectInlineTokens(child, [], tokens)
        blocks.push({
          kind: 'text',
          tag: child.tagName.toLowerCase(),
          tokens,
          font: fontString(cs),
          fontSize: fs,
          lineHeight: lh,
          color: cs.color,
          textAlign: cs.textAlign,
          letterSpacing: cs.letterSpacing,
          marginTop: parseFloat(cs.marginTop) || 0,
          marginBottom: parseFloat(cs.marginBottom) || 0,
          indent: 0,
          marker: null
        })
      } else {
        const cs = styleOf(child)
        blocks.push({
          kind: 'atom',
          node: child.cloneNode(true),
          width: child.offsetWidth || 0,
          height: child.offsetHeight || 0,
          marginTop: parseFloat(cs.marginTop) || 0,
          marginBottom: parseFloat(cs.marginBottom) || 0
        })
      }
    }
    return blocks
  }

  function layoutBox(box, section, sec, onPending) {
    ensureOriginal(box)
    restoreBox(box)
    const plainText = (box.textContent || '').replace(/\s+/g, ' ').trim()
    const margin = Math.max(0, Number(box.dataset.wrapMargin ?? 16))
    const bw = box.clientWidth
    const bh = box.clientHeight
    if (bw < 20) return

    const boxRect = toSectionRect(box, sec)
    const cx = (boxRect.left + boxRect.right) / 2
    const cy = (boxRect.top + boxRect.bottom) / 2
    const angle = parseTransformAngle(box, section)
    const boxCs = styleOf(box)
    const explicitHeight = box.style.height && box.style.height !== 'auto'
    const maskH = explicitHeight ? Math.max(bh, 1) : Math.max(bh + 360, sec.h - Math.min(boxRect.top, 0) + 120)

    const pad = margin + 4
    const candidates = [...section.querySelectorAll('.figure-frame, img:not(.figure-frame img), .shape-frame')]
    const obstacles = candidates.filter(obs => {
      if (obs === box || box.contains(obs) || obs.contains(box)) return false
      if (obs.closest('.stage-hidden')) return false
      if (obs.closest('mjx-container')) return false
      const r = toSectionRect(obs, sec)
      if (r.width < 1 || r.height < 1) return false
      const horizOverlap = r.right + pad > boxRect.left && r.left - pad < boxRect.right
      const maxBottom = explicitHeight ? boxRect.bottom : Math.max(boxRect.bottom, boxRect.top + maskH)
      const vertOverlap = r.bottom + pad > boxRect.top && r.top - pad < maxBottom
      return horizOverlap && vertOverlap
    })
    if (!obstacles.length) return

    const boxInfo = { bw, bh: Math.max(bh, 1), maskH, cx, cy, angle }
    const mask = buildObstacleMask(box, boxInfo, obstacles, margin, sec, onPending)
    if (!mask) return

    const padL = parseFloat(boxCs.paddingLeft) || 0
    const padR = parseFloat(boxCs.paddingRight) || 0
    const padT = parseFloat(boxCs.paddingTop) || 0
    const blocks = extractBlocks(box)
    if (!blocks.length) return

    const layer = document.createElement('div')
    layer.className = 'marpres-wrap-layer'
    layer.style.position = 'relative'
    layer.style.width = '100%'
    // The obstacle mask is measured from the top, so wrapped text ignores
    // vertical alignment and paragraph-spacing margins on the box's children.
    layer.style.margin = '0'
    layer.style.flex = '1 0 auto'

    let cursorY = 0
    let prevMarginBottom = 0
    const maxY = Math.max(maskH + 1200, 2400)

    for (const block of blocks) {
      cursorY += blocks.indexOf(block) === 0 ? Math.max(0, block.marginTop - padT) : Math.max(prevMarginBottom, block.marginTop)
      if (block.kind === 'atom') {
        const bLeft = 0
        const bRight = Math.max(1, bw - padL - padR)
        const needW = Math.min(block.width || bRight, bRight)
        let y = cursorY
        while (y < mask.lowestY && y < maxY) {
          const ivs = openIntervals(mask, y + padT, y + padT + Math.max(block.height, 8), bLeft + padL, bRight + padL, needW)
          if (ivs.length) break
          y += 8
        }
        const wrap = document.createElement('div')
        wrap.className = 'marpres-wrap-seg'
        wrap.style.position = 'absolute'
        wrap.style.left = '0px'
        wrap.style.top = `${y}px`
        wrap.style.width = `${bRight}px`
        wrap.append(block.node)
        layer.append(wrap, document.createTextNode('\n'))
        cursorY = y + block.height
        prevMarginBottom = block.marginBottom
        continue
      }

      const contentLeft = block.indent
      const contentRight = Math.max(contentLeft + 16, bw - padL - padR)
      const fullW = contentRight - contentLeft
      const minSeg = Math.max(20, block.fontSize * 1.1)
      const tokens = block.tokens
      let ti = 0
      let firstLine = true

      while (ti < tokens.length && cursorY < maxY) {
        if (tokens[ti].type === 'br') {
          ti++
          cursorY += block.lineHeight
          firstLine = false
          continue
        }
        const ivs = openIntervals(mask, cursorY + padT, cursorY + padT + block.lineHeight, contentLeft + padL, contentRight + padL, minSeg)
        if (!ivs.length) {
          cursorY += Math.max(4, Math.round(block.lineHeight / 4))
          continue
        }
        let placedAny = false
        for (const [rawA, rawB] of ivs) {
          const segX = rawA - padL
          const segW = rawB - rawA
          while (ti < tokens.length && tokens[ti].type === 'space') ti++
          if (ti >= tokens.length) break
          if (tokens[ti].type === 'br') {
            ti++
            break
          }
          const segTokens = []
          let usedW = 0
          let startIdx = ti
          while (ti < tokens.length) {
            const tok = tokens[ti]
            if (tok.type === 'br') break
            if (usedW + tok.width <= segW + 0.5) {
              segTokens.push(tok)
              usedW += tok.width
              ti++
            } else {
              break
            }
          }
          // Trim trailing spaces from segment.
          while (segTokens.length && segTokens[segTokens.length - 1].type === 'space') segTokens.pop()
          if (!segTokens.length && ti === startIdx) {
            // Single token wider than this segment: force-place only if segment is wide enough or past all obstacles.
            if (segW >= fullW * 0.65 || cursorY + padT >= mask.lowestY) {
              segTokens.push(tokens[ti++])
            } else {
              continue
            }
          }
          if (!segTokens.length) continue
          placedAny = true
          if (firstLine && block.marker) {
            const m = document.createElement('span')
            m.className = 'marpres-wrap-seg'
            m.textContent = block.marker
            Object.assign(m.style, {
              position: 'absolute',
              left: `${Math.max(0, segX - block.indent)}px`,
              top: `${cursorY}px`,
              width: `${Math.max(12, block.indent - 4)}px`,
              font: block.font,
              lineHeight: `${block.lineHeight}px`,
              color: block.color,
              textAlign: 'left',
              whiteSpace: 'pre'
            })
            layer.append(m)
            firstLine = false
          }
          const seg = document.createElement('span')
          seg.className = 'marpres-wrap-seg'
          Object.assign(seg.style, {
            position: 'absolute',
            left: `${segX}px`,
            top: `${cursorY}px`,
            width: `${segW}px`,
            height: `${block.lineHeight}px`,
            font: block.font,
            lineHeight: `${block.lineHeight}px`,
            color: block.color,
            letterSpacing: block.letterSpacing,
            textAlign: block.textAlign === 'justify' ? 'left' : block.textAlign,
            whiteSpace: 'pre',
            display: 'block'
          })
          appendTokens(seg, segTokens)
          layer.append(seg, document.createTextNode('\n'))
          firstLine = false
        }
        cursorY += placedAny ? block.lineHeight : Math.max(4, Math.round(block.lineHeight / 4))
      }
      prevMarginBottom = block.marginBottom
    }

    layer.style.minHeight = `${Math.ceil(cursorY)}px`
    box.replaceChildren(layer)
    box.dataset.wrapApplied = 'true'
    box.dataset.wrapText = plainText
  }

  function layoutSlide(root) {
    const section = root?.matches?.('section') ? root : root?.querySelector?.('section')
    if (!section) return Promise.resolve()
    const wrapped = [...section.querySelectorAll('[data-wrap="true"]')]
    for (const stale of section.querySelectorAll('[data-wrap-applied="true"]:not([data-wrap="true"])')) restoreBox(stale)
    if (!wrapped.length) return Promise.resolve()

    const sec = sectionMetrics(section)
    if (!sec) return Promise.resolve()
    sec.el = section

    const gen = (generations.get(section) || 0) + 1
    generations.set(section, gen)
    const pending = []
    const onPending = promise => { if (promise) pending.push(promise) }

    for (const box of wrapped) layoutBox(box, section, sec, onPending)
    if (!pending.length) return Promise.resolve()
    return Promise.all(pending).then(() => {
      if (generations.get(section) !== gen) return
      return new Promise(resolve => {
        const rerun = () => {
          if (generations.get(section) !== gen) { resolve(); return }
          layoutSlide(section).then(resolve, resolve)
        }
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(rerun)
        else setTimeout(rerun, 0)
      })
    })
  }

  async function layoutAll(doc = document) {
    const sections = [...doc.querySelectorAll('.marpit > svg[data-marpit-svg] section')]
    await Promise.all(sections.map(layoutSlide))
  }

  return { layoutSlide, layoutAll, restoreSlide }
}
