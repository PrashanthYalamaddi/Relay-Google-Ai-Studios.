// Original, offline Particle Text canvas.
// Samples monumental display text onto crisp geometric dots that scatter smoothly
// away from the pointer with spring return physics. Pauses offscreen and falls back
// to crisp static typography under prefers-reduced-motion.

const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function initParticleText(canvasId, text = 'RELAY') {
  const canvas = document.getElementById(canvasId)
  if (!canvas) return { setTheme: () => {}, destroy: () => {} }
  const ctx = canvas.getContext('2d', { alpha: true })
  if (!ctx) return { setTheme: () => {}, destroy: () => {} }

  const fallbackSpan = canvas.parentElement?.querySelector('.footer-word-fallback')
  let width = 800
  let height = 220
  let dpr = 1
  let dark = document.documentElement.dataset.theme !== 'light'
  let visible = false
  let destroyed = false
  let raf = 0
  let particles = []
  let active = false
  const pointer = { x: -9999, y: -9999, active: false }

  function buildParticles() {
    particles = []
    if (width < 120 || height < 60) return
    const off = document.createElement('canvas')
    off.width = width
    off.height = height
    const octx = off.getContext('2d')
    const fontSize = Math.max(56, Math.min(height * 0.88, width * 0.25))
    octx.clearRect(0, 0, width, height)
    octx.fillStyle = '#ffffff'
    octx.font = `800 ${Math.round(fontSize)}px "Archivo", "Helvetica Neue", Arial, sans-serif`
    octx.textAlign = 'center'
    octx.textBaseline = 'middle'
    octx.fillText(text, width * 0.5, height * 0.54)

    const img = octx.getImageData(0, 0, width, height).data
    const gap = width < 520 ? 5 : width < 960 ? 6 : 7
    for (let y = 0; y < height; y += gap) {
      for (let x = 0; x < width; x += gap) {
        const alpha = img[(y * width + x) * 4 + 3]
        if (alpha > 110) {
          particles.push({
            ox: x,
            oy: y,
            x,
            y,
            vx: 0,
            vy: 0,
            accent: (x + y) % (gap * 7) === 0
          })
        }
      }
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect()
    width = Math.max(160, Math.round(rect.width))
    height = Math.max(88, Math.round(rect.height))
    dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (reducedMedia()) {
      canvas.hidden = true
      if (fallbackSpan) fallbackSpan.hidden = false
      return
    }
    canvas.hidden = false
    if (fallbackSpan) fallbackSpan.hidden = true
    buildParticles()
    draw()
  }

  function draw() {
    ctx.clearRect(0, 0, width, height)
    const baseColor = dark ? 'rgba(220, 228, 242, 0.34)' : 'rgba(15, 23, 38, 0.24)'
    const accentColor = dark ? 'rgba(91, 130, 255, 0.78)' : 'rgba(30, 70, 219, 0.68)'
    const size = width < 520 ? 2 : 2.6
    let moving = false

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]
      if (pointer.active) {
        const dx = p.x - pointer.x
        const dy = p.y - pointer.y
        const dist = Math.hypot(dx, dy)
        const radius = 115
        if (dist < radius && dist > 0.01) {
          const force = (1 - dist / radius) * 9.5
          p.vx += (dx / dist) * force
          p.vy += (dy / dist) * force
        }
      }
      // Spring return to glyph anchor
      p.vx += (p.ox - p.x) * 0.085
      p.vy += (p.oy - p.y) * 0.085
      p.vx *= 0.8
      p.vy *= 0.8
      p.x += p.vx
      p.y += p.vy

      const disp = Math.abs(p.x - p.ox) + Math.abs(p.y - p.oy)
      if (disp > 0.25 || Math.abs(p.vx) + Math.abs(p.vy) > 0.25) moving = true

      ctx.fillStyle = disp > 6 || p.accent ? accentColor : baseColor
      ctx.fillRect(p.x - size * 0.5, p.y - size * 0.5, size, size)
    }

    if (!moving && !pointer.active) {
      active = false
    }
  }

  function loop() {
    if (destroyed || !visible || !active || document.hidden || reducedMedia()) {
      raf = 0
      return
    }
    draw()
    raf = requestAnimationFrame(loop)
  }

  function wake() {
    if (destroyed || !visible || reducedMedia()) return
    active = true
    if (!raf) raf = requestAnimationFrame(loop)
  }

  const onMove = ev => {
    const r = canvas.getBoundingClientRect()
    pointer.x = ev.clientX - r.left
    pointer.y = ev.clientY - r.top
    pointer.active = true
    wake()
  }
  const onLeave = () => {
    pointer.active = false
    wake()
  }

  canvas.addEventListener('pointermove', onMove, { passive: true })
  canvas.addEventListener('pointerleave', onLeave)

  const ro = new ResizeObserver(resize)
  ro.observe(canvas.parentElement || canvas)
  const io = new IntersectionObserver(entries => {
    visible = Boolean(entries[0]?.isIntersecting)
    if (visible) {
      draw()
      if (pointer.active) wake()
    }
  })
  io.observe(canvas)

  document.fonts?.ready?.then(() => {
    if (!destroyed) resize()
  })
  resize()

  return {
    setTheme(isDark) {
      dark = Boolean(isDark)
      if (!reducedMedia()) draw()
    },
    destroy() {
      destroyed = true
      cancelAnimationFrame(raf)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerleave', onLeave)
      ro.disconnect()
      io.disconnect()
    }
  }
}
