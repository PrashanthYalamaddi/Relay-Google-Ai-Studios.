// Kinetic choreography and micro-interaction engine powered by vendored GSAP 3.15.1.
// Coordinates scroll-progress hairline, hero parallax, pointer-tracked specular spotlights,
// subtle 3D card tilt, magnetic CTAs, sliding tab gliders, GSAP Flip board transitions,
// masked entrance reveals, vault shutter transition, and fine-pointer contextual reticle.

import { gsap, ScrollTrigger, Flip } from './vendor/gsap.mjs'
import { initSmoothScroll } from './smooth-scroll.mjs'

gsap.registerPlugin(ScrollTrigger, Flip)

const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

let mm = null
let smooth = null
let revealTriggers = []
let activeSpotlights = new Set()
let cursorXTo = null
let cursorYTo = null

export function scrollToY(y, instant = false) {
  if (smooth) smooth.scrollToY(y, instant)
  else window.scrollTo({ top: y, behavior: instant ? 'instant' : 'smooth' })
}

export function scrollToEl(el, offset = 84) {
  if (smooth) smooth.scrollToEl(el, offset)
  else el?.scrollIntoView({ behavior: reducedMedia() ? 'instant' : 'smooth' })
}

export function refreshScrollReveals() {
  for (const st of revealTriggers) st.kill()
  revealTriggers = []
  smooth?.sync()
  if (reducedMedia()) return

  // Reversible 3D tilt-up on home hero 3-pane workspace preview
  const frameOuter = document.querySelector('.hl-app-frame-outer')
  const heroCard = document.querySelector('.hl-hero-card')
  if (frameOuter && heroCard && !document.getElementById('home-landing')?.hidden) {
    const t = gsap.fromTo(
      frameOuter,
      { rotateX: 8, scale: 0.955, y: 18 },
      {
        rotateX: 0,
        scale: 1,
        y: 0,
        ease: 'none',
        scrollTrigger: {
          trigger: heroCard,
          start: 'top top',
          end: 'bottom 76%',
          scrub: 0.65,
          invalidateOnRefresh: true
        }
      }
    )
    if (t.scrollTrigger) revealTriggers.push(t.scrollTrigger)
  }

  // Slow, smooth, unhurried geometry & framing scroll-load transitions across ALL visible sections (opacity always stays 1)
  const revealSel = [
    '.hl-squad-strip',
    '.hl-sec-head',
    '.hl-bcard',
    '.hl-flow-copy',
    '.hl-flow-vis',
    '.hl-marquee-wrap',
    '.hl-stat-box',
    '.hl-story-featured',
    '.hl-story-card',
    '.hl-faq-list details',
    '.hl-cta-card',
    '.hl-footer-grid > *',
    '.handoff-strip',
    '.workspace-controls',
    '.board-column',
    '.telemetry-card',
    '.admin-systems-card',
    '.neon-tube-section',
    '.bento-card',
    '.step-card',
    '.faq-section',
    '.site-footer'
  ].join(', ')

  for (const el of document.querySelectorAll(revealSel)) {
    if (el.offsetParent === null) continue
    const t = gsap.fromTo(
      el,
      { '--sy': '42px', '--sc': 0.962 },
      {
        '--sy': '0px',
        '--sc': 1,
        duration: 1.02,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: el,
          start: 'top 95%',
          toggleActions: 'play none none reverse',
          invalidateOnRefresh: true
        }
      }
    )
    if (t.scrollTrigger) revealTriggers.push(t.scrollTrigger)
  }
  ScrollTrigger.refresh()
}

export function initMotion() {
  if (mm) mm.revert()
  if (smooth) smooth.destroy()
  smooth = initSmoothScroll()
  mm = gsap.matchMedia()

  const progressEl = document.getElementById('scroll-progress')
  const setProgress = progressEl ? gsap.quickSetter(progressEl, 'scaleX') : null

  const updateScrollProgress = () => {
    if (!setProgress) return
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
    setProgress(Math.max(0, Math.min(1, window.scrollY / max)))
  }

  let resizeTimer = 0
  const onResize = () => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      updateScrollProgress()
      syncAllGliders(true)
      ScrollTrigger.refresh()
    }, 120)
  }

  window.addEventListener('scroll', updateScrollProgress, { passive: true })
  window.addEventListener('resize', onResize, { passive: true })
  updateScrollProgress()

  mm.add('(prefers-reduced-motion: no-preference)', () => {
    // Subtle typographic parallax on monumental numeral as user scrolls past hero
    const hero = document.querySelector('.hero-stage')
    const numeral = document.querySelector('.numeral-wrap')
    let heroTrigger = null
    if (hero && numeral) {
      heroTrigger = gsap.to(numeral, {
        y: -26,
        ease: 'none',
        scrollTrigger: {
          trigger: hero,
          start: 'top top',
          end: 'bottom top',
          scrub: true,
          invalidateOnRefresh: true
        }
      })
    }

    // Event-delegated pointer-tracked specular spotlights & 3D tilt
    let moveRaf = 0
    let cursorIdleTimer = 0
    let lastEvent = null
    const cursorEl = document.getElementById('studio-cursor')
    const cursorLabel = cursorEl?.querySelector('[data-cursor-label]')
    if (cursorEl) {
      cursorXTo = gsap.quickTo(cursorEl, 'x', { duration: 0.18, ease: 'power3.out' })
      cursorYTo = gsap.quickTo(cursorEl, 'y', { duration: 0.18, ease: 'power3.out' })
    }
    const hideCursor = () => cursorEl?.classList.remove('is-visible', 'is-hover', 'is-labeled', 'is-press')

    let hoveredTilt = null
    let hoveredMagnetic = null

    const clearTilt = () => {
      if (!hoveredTilt) return
      hoveredTilt.style.setProperty('--rx', '0deg')
      hoveredTilt.style.setProperty('--ry', '0deg')
      hoveredTilt = null
    }

    const clearMagnetic = () => {
      if (!hoveredMagnetic) return
      gsap.to(hoveredMagnetic, { x: 0, y: 0, duration: 0.48, ease: 'elastic.out(1, 0.55)', overwrite: 'auto' })
      hoveredMagnetic = null
    }

    const processPointer = () => {
      moveRaf = 0
      const ev = lastEvent
      if (!ev) return
      const target = ev.target instanceof Element ? ev.target : null

      const isPointerLike = ev.pointerType !== 'touch'
      // Contextual reticle (keeps native OS cursor visible; hides cleanly on dialog or idle)
      if (cursorEl && isPointerLike && cursorXTo && cursorYTo) {
        if (document.querySelector('dialog[open]')) {
          hideCursor()
        } else {
          cursorEl.classList.add('is-visible')
          cursorXTo(ev.clientX)
          cursorYTo(ev.clientY)
          clearTimeout(cursorIdleTimer)
          cursorIdleTimer = setTimeout(hideCursor, 1600)
          const labeled = target?.closest('[data-cursor]')
          const interactive = target?.closest('button, a, select, input, textarea, summary, [role="option"]')
          if (labeled) {
            const text = labeled.getAttribute('data-cursor') || ''
            if (cursorLabel) cursorLabel.textContent = text
            cursorEl.classList.toggle('is-labeled', Boolean(text))
            cursorEl.classList.toggle('is-hover', !text)
          } else {
            cursorEl.classList.remove('is-labeled')
            cursorEl.classList.toggle('is-hover', Boolean(interactive))
          }
        }
      }

      // Spotlight update on matching ancestors
      const spotSel = '[data-spotlight], .hl-bcard, .hl-flow-vis, .hl-stat-box, .hl-story-card, .hl-mode-card, .bento-card, .step-card'
      const nextSpots = new Set()
      let node = target?.closest(spotSel)
      while (node) {
        nextSpots.add(node)
        const r = node.getBoundingClientRect()
        node.style.setProperty('--mx', `${(ev.clientX - r.left).toFixed(1)}px`)
        node.style.setProperty('--my', `${(ev.clientY - r.top).toFixed(1)}px`)
        node = node.parentElement?.closest(spotSel) || null
      }
      for (const old of activeSpotlights) {
        if (!nextSpots.has(old)) {
          old.style.setProperty('--mx', '-999px')
          old.style.setProperty('--my', '-999px')
        }
      }
      activeSpotlights = nextSpots

      // Subtle 3D perspective tilt on cards, home showcase tiles, and vault pass
      if (isPointerLike) {
        const tiltEl = target?.closest(
          '.task-card, .tl-item, .vault-key-card, .hl-bcard, .hl-flow-vis, .hl-stat-box, .hl-story-card, .hl-mode-card, .bento-card, .step-card'
        )
        if (tiltEl && !tiltEl.classList.contains('is-dragging')) {
          if (hoveredTilt && hoveredTilt !== tiltEl) clearTilt()
          hoveredTilt = tiltEl
          const r = tiltEl.getBoundingClientRect()
          const nx = ((ev.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2
          const ny = ((ev.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2
          const maxDeg = tiltEl.classList.contains('hl-bcard') || tiltEl.classList.contains('hl-flow-vis') ? 3.2 : 4.6
          tiltEl.style.setProperty('--rx', `${(-ny * maxDeg).toFixed(2)}deg`)
          tiltEl.style.setProperty('--ry', `${(nx * maxDeg).toFixed(2)}deg`)
        } else {
          clearTilt()
        }

        // Magnetic pull on primary CTAs & home action pills
        const magEl = target?.closest('[data-magnetic]:not(:disabled), .hl-btn-white:not(:disabled), .hl-btn-dark:not(:disabled), .hl-nav-cta:not(:disabled)')
        if (magEl) {
          if (hoveredMagnetic && hoveredMagnetic !== magEl) clearMagnetic()
          hoveredMagnetic = magEl
          const r = magEl.getBoundingClientRect()
          const dx = Math.max(-8, Math.min(8, (ev.clientX - (r.left + r.width / 2)) * 0.16))
          const dy = Math.max(-5, Math.min(5, (ev.clientY - (r.top + r.height / 2)) * 0.2))
          gsap.to(magEl, { x: dx, y: dy, duration: 0.2, ease: 'power2.out', overwrite: 'auto' })
        } else {
          clearMagnetic()
        }
      }
    }

    const onPointerMove = ev => {
      lastEvent = ev
      if (!moveRaf) moveRaf = requestAnimationFrame(processPointer)
    }
    const onPointerDown = () => {
      cursorEl?.classList.add('is-press')
      clearMagnetic()
    }
    const onPointerUp = () => {
      cursorEl?.classList.remove('is-press')
    }
    const onPointerLeave = () => {
      clearTimeout(cursorIdleTimer)
      hideCursor()
      clearTilt()
      clearMagnetic()
      for (const old of activeSpotlights) {
        old.style.setProperty('--mx', '-999px')
        old.style.setProperty('--my', '-999px')
      }
      activeSpotlights.clear()
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('pointerup', onPointerUp, { passive: true })
    window.addEventListener('scroll', hideCursor, { passive: true })
    document.addEventListener('pointerleave', onPointerLeave)

    return () => {
      if (moveRaf) cancelAnimationFrame(moveRaf)
      clearTimeout(cursorIdleTimer)
      heroTrigger?.kill()
      clearTilt()
      clearMagnetic()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('scroll', hideCursor)
      document.removeEventListener('pointerleave', onPointerLeave)
    }
  })

  requestAnimationFrame(() => syncAllGliders(true))

  return () => {
    clearTimeout(resizeTimer)
    window.removeEventListener('scroll', updateScrollProgress)
    window.removeEventListener('resize', onResize)
    for (const st of revealTriggers) st.kill()
    revealTriggers = []
    smooth?.destroy()
    smooth = null
    mm?.revert()
    mm = null
  }
}

export function animateEntrance(containerSel) {
  if (reducedMedia()) return
  const root = typeof containerSel === 'string' ? document.querySelector(containerSel) : containerSel
  if (!root) return
  const masked = [...root.querySelectorAll('.reveal-mask > *')]
  if (masked.length) {
    gsap.fromTo(
      masked,
      { yPercent: 32 },
      { yPercent: 0, duration: 0.52, stagger: 0.06, ease: 'power4.out', overwrite: 'auto', clearProps: 'transform' }
    )
  }
  const items = [...root.querySelectorAll('[data-stagger]')]
  if (items.length) {
    gsap.fromTo(
      items,
      { y: 12 },
      { y: 0, duration: 0.42, stagger: 0.04, delay: 0.08, ease: 'power3.out', overwrite: 'auto', clearProps: 'transform' }
    )
  }
}

export function runVaultTransition(swapFn) {
  const curtain = document.getElementById('vault-curtain')
  if (!curtain || reducedMedia()) {
    swapFn()
    requestAnimationFrame(() => syncAllGliders(true))
    return
  }
  const line = curtain.querySelector('.curtain-line')
  curtain.hidden = false
  gsap.killTweensOf(curtain)
  if (line) gsap.killTweensOf(line)

  const tl = gsap.timeline({
    onComplete: () => {
      curtain.hidden = true
      gsap.set(curtain, { clipPath: 'inset(100% 0 0 0)' })
      if (line) gsap.set(line, { scaleX: 0 })
      ScrollTrigger.refresh()
    }
  })

  tl.fromTo(curtain, { clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0% 0 0 0)', duration: 0.2, ease: 'power3.inOut' })
  if (line) {
    tl.fromTo(line, { scaleX: 0, transformOrigin: '0 50%' }, { scaleX: 1, duration: 0.14, ease: 'power2.out' }, 0.08)
  }
  tl.add(() => {
    swapFn()
    window.scrollTo({ top: 0, behavior: 'instant' })
    requestAnimationFrame(() => syncAllGliders(true))
  })
  tl.to(curtain, { clipPath: 'inset(0% 0 100% 0)', duration: 0.22, ease: 'power3.inOut' })
}

export function syncGlider(groupEl, activeSelector, immediate = false) {
  if (!groupEl || groupEl.offsetWidth === 0) return
  const active = groupEl.querySelector(activeSelector)
  if (!active || active.offsetWidth === 0) return

  let glider = groupEl.querySelector(':scope > .tab-glider')
  if (!glider) {
    glider = document.createElement('span')
    glider.className = 'tab-glider'
    glider.setAttribute('aria-hidden', 'true')
    groupEl.prepend(glider)
    groupEl.classList.add('has-glider')
  }

  const gRect = groupEl.getBoundingClientRect()
  const aRect = active.getBoundingClientRect()
  const x = aRect.left - gRect.left + groupEl.scrollLeft - groupEl.clientLeft
  const y = aRect.top - gRect.top - groupEl.clientTop
  const w = aRect.width
  const h = aRect.height
  const isUnderline = groupEl.classList.contains('view-tabs')

  const props = isUnderline ? { x, width: w } : { x, y, width: w, height: h }
  if (immediate || reducedMedia() || !glider.dataset.positioned) {
    gsap.set(glider, props)
    glider.dataset.positioned = '1'
  } else {
    gsap.to(glider, { ...props, duration: 0.26, ease: 'power3.out', overwrite: 'auto' })
  }
}

export function syncAllGliders(immediate = false) {
  syncGlider(document.querySelector('.camera-presets'), 'button[aria-pressed="true"]', immediate)
  syncGlider(document.getElementById('tone-group'), 'button[aria-pressed="true"]', immediate)
  syncGlider(document.getElementById('view-tabs'), 'button[aria-selected="true"]', immediate)
  syncGlider(document.getElementById('graph-tabs'), 'button[aria-selected="true"]', immediate)
}

export function captureBoardFlip() {
  if (reducedMedia()) return null
  const pane = document.getElementById('view-board')
  if (!pane || pane.hidden) return null
  const cards = pane.querySelectorAll('.task-card[data-id]')
  if (!cards.length) return null
  return Flip.getState(cards, { props: 'transform' })
}

export function playBoardFlip(state) {
  if (!state || reducedMedia()) return
  const pane = document.getElementById('view-board')
  if (!pane || pane.hidden) return
  Flip.from(state, {
    duration: 0.34,
    ease: 'power3.out',
    absolute: false,
    nested: true,
    prune: true,
    simple: true,
    clearProps: 'transform'
  })
}

export function animateViewSwitch(paneEl) {
  if (!paneEl || reducedMedia()) return
  gsap.fromTo(paneEl, { y: 10 }, { y: 0, duration: 0.24, ease: 'power3.out', overwrite: 'auto', clearProps: 'transform' })
}

let pulseTimer = 0
export function pulseRailComplete() {
  const meter = document.getElementById('meter')
  if (!meter || reducedMedia()) return
  clearTimeout(pulseTimer)
  meter.classList.remove('is-complete-pulse')
  void meter.offsetWidth
  meter.classList.add('is-complete-pulse')
  pulseTimer = setTimeout(() => meter.classList.remove('is-complete-pulse'), 950)
}
