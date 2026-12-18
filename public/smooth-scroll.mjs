// Silky inertial smooth scroll engine integrated with GSAP ScrollTrigger.
// Preserves native scroll inside dialogs, drawers, chat feeds, and touch devices,
// and disables automatically under prefers-reduced-motion.

import { ScrollTrigger } from './vendor/gsap.mjs'

const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function findInnerScroller(startEl, deltaY) {
  let el = startEl instanceof Element ? startEl : null
  while (el && el !== document.body && el !== document.documentElement) {
    const style = getComputedStyle(el)
    const oy = style.overflowY
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
      const atTop = el.scrollTop <= 0
      const atBot = el.scrollTop + el.clientHeight >= el.scrollHeight - 1
      if ((deltaY < 0 && !atTop) || (deltaY > 0 && !atBot)) return el
    }
    el = el.parentElement
  }
  return null
}

function maxScrollY() {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
}

export function initSmoothScroll() {
  let currentY = window.scrollY
  let targetY = window.scrollY
  let raf = 0
  let lastTs = 0
  let animating = false

  function step(ts) {
    raf = 0
    if (reducedMedia()) {
      animating = false
      return
    }
    const dt = lastTs ? Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)) : 0.016
    lastTs = ts

    const limit = maxScrollY()
    targetY = Math.max(0, Math.min(limit, targetY))
    const diff = targetY - currentY

    if (Math.abs(diff) < 0.45) {
      currentY = targetY
      window.scrollTo({ top: currentY, behavior: 'instant' })
      ScrollTrigger.update()
      animating = false
      return
    }

    // Velvety exponential damping for silky deceleration
    const factor = 1 - Math.exp(-dt * 6.8)
    currentY += diff * factor
    window.scrollTo({ top: currentY, behavior: 'instant' })
    ScrollTrigger.update()
    raf = requestAnimationFrame(step)
  }

  function kick() {
    if (raf || reducedMedia()) return
    animating = true
    lastTs = 0
    raf = requestAnimationFrame(step)
  }

  const onWheel = ev => {
    if (reducedMedia() || ev.ctrlKey || ev.metaKey) return
    if (document.querySelector('dialog[open]')) return
    const delta =
      ev.deltaMode === 1 ? ev.deltaY * 32 : ev.deltaMode === 2 ? ev.deltaY * window.innerHeight * 0.85 : ev.deltaY
    if (findInnerScroller(ev.target, delta)) return

    ev.preventDefault()
    if (!animating) {
      currentY = window.scrollY
      targetY = window.scrollY
    }
    const clampedStep = Math.max(-240, Math.min(240, delta * 0.92))
    targetY = Math.max(0, Math.min(maxScrollY(), targetY + clampedStep))
    kick()
  }

  const onNativeScroll = () => {
    if (!animating) {
      currentY = window.scrollY
      targetY = window.scrollY
    } else if (Math.abs(window.scrollY - currentY) > 8) {
      // External scroll (scrollbar drag, keyboard End/PageDown, or programmatic jump) takes over cleanly
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      animating = false
      currentY = window.scrollY
      targetY = window.scrollY
    }
  }

  const onAnchorClick = ev => {
    const a = ev.target instanceof Element ? ev.target.closest('a[href^="#"]') : null
    if (!a) return
    const id = a.getAttribute('href')?.slice(1)
    if (!id) return
    const target = document.getElementById(id)
    if (!target) return
    ev.preventDefault()
    const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - 82)
    scrollToY(top, reducedMedia())
  }

  function scrollToY(y, instant = false) {
    const clamped = Math.max(0, Math.min(maxScrollY(), y))
    if (instant || reducedMedia()) {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      animating = false
      currentY = clamped
      targetY = clamped
      window.scrollTo({ top: clamped, behavior: 'instant' })
      ScrollTrigger.update()
      return
    }
    if (!animating) currentY = window.scrollY
    targetY = clamped
    kick()
  }

  function scrollToEl(el, offset = 84) {
    if (!el) return
    const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset)
    scrollToY(top, reducedMedia())
  }

  window.addEventListener('wheel', onWheel, { passive: false })
  window.addEventListener('scroll', onNativeScroll, { passive: true })
  document.addEventListener('click', onAnchorClick)

  return {
    scrollToY,
    scrollToEl,
    sync: () => {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      animating = false
      currentY = window.scrollY
      targetY = window.scrollY
      ScrollTrigger.refresh()
    },
    destroy: () => {
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('scroll', onNativeScroll)
      document.removeEventListener('click', onAnchorClick)
    }
  }
}
