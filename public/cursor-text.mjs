// Original, offline Staggered Text (letter/word/line masked reveal) and
// Live Cursor Text (named cursors gathering around a phrase, bound strictly
// to observed SSE-connected sessions with zero fabricated users).

import { gsap } from './vendor/gsap.mjs'

const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const SVG_NS = 'http://www.w3.org/2000/svg'

export function staggerText(el, { mode = 'words', duration = 0.56, stagger = 0.045, delay = 0 } = {}) {
  if (!el) return
  const raw = el.dataset.staggerSource || el.textContent || ''
  el.dataset.staggerSource = raw
  if (reducedMedia() || !raw.trim()) {
    el.textContent = raw
    return
  }

  const tokens = mode === 'chars' ? [...raw] : raw.split(/(\s+)/)
  el.replaceChildren()
  el.setAttribute('aria-label', raw)

  const units = []
  for (const tok of tokens) {
    if (!tok) continue
    if (/^\s+$/.test(tok)) {
      el.append(document.createTextNode(tok))
      continue
    }
    const mask = document.createElement('span')
    mask.className = 'stagger-mask'
    mask.setAttribute('aria-hidden', 'true')
    const inner = document.createElement('span')
    inner.className = 'stagger-unit'
    inner.textContent = tok
    mask.append(inner)
    el.append(mask)
    units.push(inner)
  }

  if (!units.length) return
  gsap.fromTo(
    units,
    { yPercent: 112 },
    {
      yPercent: 0,
      duration,
      stagger,
      delay,
      ease: 'power4.out',
      clearProps: 'transform'
    }
  )
}

function pointerSvg(color) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', '14')
  svg.setAttribute('height', '16')
  svg.setAttribute('viewBox', '0 0 14 16')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', 'M1.5 1.5L12 7.2L6.8 8.6L4.6 13.8L1.5 1.5Z')
  path.setAttribute('fill', color || '#2E5BFF')
  path.setAttribute('stroke', '#FFFFFF')
  path.setAttribute('stroke-width', '1.25')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)
  return svg
}

// Deterministic non-overlapping anchor orbits strictly inside the padded stage
const ANCHORS = [
  { x: 6, y: 12, dx: 10, dy: 5, comment: 'Viewing' },
  { x: 58, y: 12, dx: -10, dy: 5, comment: 'Synced' },
  { x: 8, y: 72, dx: 12, dy: -4, comment: 'Active' },
  { x: 58, y: 72, dx: -10, dy: -4, comment: 'Online' },
  { x: 32, y: 8, dx: 8, dy: 4, comment: 'Live' },
  { x: 32, y: 76, dx: -8, dy: -4, comment: 'Ready' }
]

const SAMPLE_CURSORS = [
  { name: 'Y.Prashanth', color: '#2448B5' },
  { name: 'Sivicharan', color: '#087266' },
  { name: 'Akil', color: '#7540A7' },
  { name: 'Vamshi', color: '#9B4829' }
]

export function initCursorText(stageId, phraseId, noteId) {
  const stage = document.getElementById(stageId)
  const phraseEl = document.getElementById(phraseId)
  const noteEl = document.getElementById(noteId)
  if (!stage || !phraseEl) return { update: () => {}, destroy: () => {} }

  let tweens = []

  function clearTweens() {
    for (const t of tweens) t.kill()
    tweens = []
  }

  function update({ connections = [], tabCount = 1, activeTaskTitle = '', sample = false } = {}) {
    clearTweens()
    // Remove previous cursor tags
    for (const old of stage.querySelectorAll('.live-cursor-chip')) old.remove()

    const count = Math.max(1, Number(tabCount) || 1)
    const users = connections.length ? connections : []
    phraseEl.textContent = count === 1 ? '1 active session' : `${count} active sessions`
    stage.classList.toggle('is-multi', count > 1)

    if (noteEl) {
      if (sample) {
        noteEl.textContent = 'Sample teammate cursors. The session count reflects connected tabs.'
      } else if (count > 1) {
        const names = users.map(u => u.name).slice(0, 4).join(', ')
        noteEl.textContent = `${names} connected over Server-Sent Events right now.`
      } else {
        noteEl.textContent = 'Only your tab is connected. Open a second tab or share an invite code to see teammate cursors gather here.'
      }
    }

    const displayList = sample ? SAMPLE_CURSORS : users.slice(0, ANCHORS.length)
    displayList.forEach((u, idx) => {
      const anchor = ANCHORS[idx]
      const chip = document.createElement('div')
      chip.className = 'live-cursor-chip'
      chip.style.left = `${anchor.x}%`
      chip.style.top = `${anchor.y}%`
      const color = u.color || (idx === 0 ? '#2E5BFF' : '#0D9488')
      const badge = document.createElement('span')
      badge.className = 'live-cursor-badge'
      badge.style.setProperty('--cursor-color', color)
      const label = sample ? u.name : idx === 0 && activeTaskTitle ? `${u.name}: ${activeTaskTitle.slice(0, 18)}` : `${u.name}: ${anchor.comment}`
      badge.textContent = label
      chip.append(pointerSvg(color), badge)
      stage.append(chip)

      if (!reducedMedia()) {
        const tw = gsap.to(chip, {
          x: anchor.dx,
          y: anchor.dy,
          duration: 2.2 + idx * 0.45,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          delay: idx * 0.2
        })
        tweens.push(tw)
      }
    })
  }

  return {
    update,
    destroy: clearTweens
  }
}
