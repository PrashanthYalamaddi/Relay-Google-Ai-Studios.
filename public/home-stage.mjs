// Luminous animated pixel-grid mosaic wave background for the Relay home hero and closing CTA.
// Reproduces the undulating shimmering square-tile light curtain motion from the user reference
// in Relay's electric cobalt-sapphire studio palette (light and dark theme aware).
// Crisp geometric tiles only: zero dithering, zero shadowBlur, zero blurred glow layers.

const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function mix(a, b, t) {
  return a + (b - a) * t
}

function mixRgb(c0, c1, t) {
  return [
    Math.round(mix(c0[0], c1[0], t)),
    Math.round(mix(c0[1], c1[1], t)),
    Math.round(mix(c0[2], c1[2], t))
  ]
}

function tileHash(c, r) {
  let n = Math.imul(c + 37, 374761393) + Math.imul(r + 17, 668265263)
  n = (n ^ (n >>> 13)) * 1274126177
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

const LIGHT_STOPS = [
  [255, 255, 255], // Pure studio white
  [234, 242, 255], // Ice sapphire
  [172, 202, 255], // Soft luminous sky cobalt
  [84, 134, 255],  // Vivid electric cobalt
  [30, 74, 232]    // Deep royal cobalt base
]

const DARK_STOPS = [
  [0, 0, 0],       // True OLED black
  [7, 14, 38],     // Deep midnight indigo
  [18, 44, 134],   // Royal indigo-blue
  [40, 86, 242],   // Vivid electric cobalt
  [88, 138, 255]   // Luminous sapphire crest
]

function sampleRamp(stops, t) {
  const clamped = Math.max(0, Math.min(1, t))
  const scaled = clamped * (stops.length - 1)
  const idx = Math.min(stops.length - 2, Math.floor(scaled))
  const frac = scaled - idx
  return mixRgb(stops[idx], stops[idx + 1], frac)
}

function attachMosaic(canvas, { variant = 'hero' } = {}) {
  const host = canvas?.parentElement
  if (!canvas || !host) return { pulse: () => {}, setTheme: () => {}, destroy: () => {} }
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return { pulse: () => {}, setTheme: () => {}, destroy: () => {} }

  let w = 0
  let h = 0
  let dpr = 1
  let cell = 34
  let cols = 0
  let rows = 0
  let raf = 0
  let visible = true
  let destroyed = false
  let dark = document.documentElement.dataset.theme === 'dark'
  let time = 0
  let lastTs = performance.now()
  let trail = new Float32Array(0)
  const pointer = { x: -9999, y: -9999, active: false }
  const ripples = []

  function spawnRipple(rx, ry) {
    if (ripples.length > 5) ripples.shift()
    ripples.push({ x: rx, y: ry, r: 0, maxR: Math.max(w, h) * 0.72, energy: 1 })
  }

  function resize() {
    const rect = host.getBoundingClientRect()
    w = Math.max(1, Math.round(rect.width))
    h = Math.max(1, Math.round(rect.height))
    dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    cell = w < 560 ? 26 : 34
    cols = Math.ceil(w / cell) + 1
    rows = Math.ceil(h / cell) + 1
    trail = new Float32Array(cols * rows)
    canvas.width = Math.max(1, Math.round(w * dpr))
    canvas.height = Math.max(1, Math.round(h * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (reducedMedia()) draw(0.016, true)
  }

  function draw(dt, staticFrame = false) {
    if (!staticFrame) {
      time += dt
      const decay = Math.pow(0.14, dt)
      for (let i = 0; i < trail.length; i++) {
        if (trail[i] > 0.004) trail[i] *= decay
        else trail[i] = 0
      }
      if (pointer.active) {
        const pc = Math.floor(pointer.x / cell)
        const pr = Math.floor(pointer.y / cell)
        for (let dr = -3; dr <= 3; dr++) {
          for (let dc = -3; dc <= 3; dc++) {
            const c = pc + dc
            const r = pr + dr
            if (c < 0 || c >= cols || r < 0 || r >= rows) continue
            const dist = Math.hypot(dc, dr)
            if (dist <= 3.2) {
              const boost = (1 - dist / 3.2) ** 2 * 0.85
              const idx = r * cols + c
              if (boost > trail[idx]) trail[idx] = boost
            }
          }
        }
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i]
        rp.r += dt * Math.max(380, w * 0.45)
        rp.energy = Math.max(0, 1 - rp.r / rp.maxR)
        if (rp.energy <= 0.01) ripples.splice(i, 1)
      }
    }

    const stops = dark ? DARK_STOPS : LIGHT_STOPS
    const t = staticFrame ? 2.4 : time
    const scrollShift = Math.min(80, window.scrollY * 0.06)

    // Base studio canvas fill
    const bg = stops[0]
    ctx.fillStyle = `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`
    ctx.fillRect(0, 0, w, h)

    // Render crisp square luminous pixel-mosaic wave tiles
    const baseTopFrac = variant === 'hero' ? 0.22 : 0.04
    const dipFrac = variant === 'hero' ? 0.19 : 0.14

    for (let r = 0; r < rows; r++) {
      const cy = r * cell + cell * 0.5
      for (let c = 0; c < cols; c++) {
        const cx = c * cell + cell * 0.5
        const u = cx / Math.max(1, w)
        const vNorm = cy / Math.max(1, h)

        // Arched luminous horizon crest (higher on wings, gracefully dipped behind headline)
        const arch = Math.sin(u * Math.PI)
        const waveOffset =
          Math.sin(u * 4.4 + t * 0.52) * (h * 0.042) +
          Math.cos(u * 2.3 - t * 0.36) * (h * 0.028)
        const crestY = h * (baseTopFrac + dipFrac * arch) + waveOffset - scrollShift * 0.35

        const verticalDepth = smoothstep(crestY - cell * 2.2, h * 0.98, cy)
        const idx = r * cols + c
        const wake = trail[idx] || 0

        // Ripple energy across tiles
        let rip = 0
        for (const rp of ripples) {
          const dist = Math.abs(Math.hypot(cx - rp.x, cy - rp.y) - rp.r)
          if (dist < cell * 1.8) {
            rip = Math.max(rip, (1 - dist / (cell * 1.8)) * rp.energy * 0.65)
          }
        }

        if (verticalDepth <= 0.01 && wake <= 0.01 && rip <= 0.01) continue

        // Layered billowing curtain waves across grid coordinates
        const curtainA = Math.sin(c * 0.32 - t * 1.05 + r * 0.16) * 0.5 + 0.5
        const curtainB = Math.cos(r * 0.28 + t * 0.78 - c * 0.21) * 0.5 + 0.5
        const curtainC = Math.sin((c - r * 0.7) * 0.24 + t * 0.62) * 0.5 + 0.5
        const waveField = curtainA * 0.45 + curtainB * 0.35 + curtainC * 0.2

        // Per-tile deterministic shimmering pulse (smooth architectural light blocks)
        const h1 = tileHash(c, r)
        const h2 = tileHash(c * 7 + 3, r * 11 + 5)
        const freq = 0.55 + h1 * 1.35
        const phase = h2 * Math.PI * 2
        const rawPulse = Math.sin(t * freq + phase)
        const shimmer = rawPulse > 0 ? Math.pow(rawPulse, 3.2) * (0.28 + h1 * 0.42) : 0

        // Combine vertical gradient, curtain modulation, and tile shimmer
        const intensity = Math.max(
          0,
          Math.min(1, verticalDepth * (0.72 + waveField * 0.34) + (wake + rip) * 0.35)
        )

        let [R, G, B] = sampleRamp(stops, intensity)

        // Brighten individual lit mosaic blocks cleanly (crisp luminous tile highlight)
        const highlight = Math.min(0.88, (shimmer * (0.35 + verticalDepth * 0.65) + wake * 0.58 + rip * 0.5))
        if (highlight > 0.02) {
          const flareTarget = dark ? [196, 222, 255] : [255, 255, 255]
          ;[R, G, B] = mixRgb([R, G, B], flareTarget, highlight * (dark ? 0.52 : 0.68))
        }

        ctx.fillStyle = `rgb(${R}, ${G}, ${B})`
        ctx.fillRect(c * cell, r * cell, cell, cell)

        // Subtle crisp architectural tile edge inside active mosaic band
        const edgeAlpha = (verticalDepth * 0.32 + highlight * 0.28 + wake * 0.25) * (dark ? 0.45 : 0.75)
        if (edgeAlpha > 0.03) {
          ctx.strokeStyle = dark
            ? `rgba(182, 212, 255, ${Math.min(0.32, edgeAlpha).toFixed(3)})`
            : `rgba(255, 255, 255, ${Math.min(0.56, edgeAlpha).toFixed(3)})`
          ctx.lineWidth = 1
          ctx.strokeRect(c * cell + 0.5, r * cell + 0.5, cell - 1, cell - 1)
        }
      }
    }

    // Crisp faint square studio grid across the upper half so the full chamber stays structurally unified
    ctx.strokeStyle = dark ? 'rgba(180, 206, 255, 0.045)' : 'rgba(22, 54, 158, 0.045)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let x = 0; x <= w; x += cell) {
      ctx.moveTo(x + 0.5, 0)
      ctx.lineTo(x + 0.5, h)
    }
    for (let y = 0; y <= h; y += cell) {
      ctx.moveTo(0, y + 0.5)
      ctx.lineTo(w, y + 0.5)
    }
    ctx.stroke()
  }

  function frame(ts) {
    if (destroyed) return
    raf = 0
    if (!visible || document.hidden || reducedMedia()) return
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000))
    lastTs = ts
    draw(dt, false)
    raf = requestAnimationFrame(frame)
  }

  function startLoop() {
    if (destroyed || raf || !visible || document.hidden) return
    if (reducedMedia()) {
      draw(0.016, true)
      return
    }
    lastTs = performance.now()
    raf = requestAnimationFrame(frame)
  }

  const onMove = ev => {
    const r = host.getBoundingClientRect()
    pointer.x = ev.clientX - r.left
    pointer.y = ev.clientY - r.top
    pointer.active = true
  }
  const onLeave = () => {
    pointer.active = false
  }
  const onDown = ev => {
    const r = host.getBoundingClientRect()
    spawnRipple(ev.clientX - r.left, ev.clientY - r.top)
  }
  const onVis = () => {
    if (!document.hidden) startLoop()
  }

  const ro = new ResizeObserver(resize)
  ro.observe(host)
  const io = new IntersectionObserver(
    entries => {
      visible = Boolean(entries[0]?.isIntersecting)
      if (visible) startLoop()
      else if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    },
    { rootMargin: '180px 0px' }
  )
  io.observe(host)

  host.addEventListener('pointermove', onMove, { passive: true })
  host.addEventListener('pointerleave', onLeave)
  host.addEventListener('pointerdown', onDown, { passive: true })
  document.addEventListener('visibilitychange', onVis)
  resize()
  startLoop()

  return {
    pulse: () => spawnRipple(w * 0.5, h * 0.45),
    setTheme: isDark => {
      dark = Boolean(isDark)
      if (reducedMedia() || !raf) draw(0.016, true)
    },
    destroy: () => {
      destroyed = true
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerleave', onLeave)
      host.removeEventListener('pointerdown', onDown)
      document.removeEventListener('visibilitychange', onVis)
    }
  }
}

export function initHomeStage() {
  const hero = attachMosaic(document.getElementById('hl-hero-canvas'), { variant: 'hero' })
  const cta = attachMosaic(document.getElementById('hl-cta-canvas'), { variant: 'cta' })
  return {
    pulse: () => {
      hero.pulse()
      cta.pulse()
    },
    setTheme: isDark => {
      hero.setTheme(isDark)
      cta.setTheme(isDark)
    },
    destroy: () => {
      hero.destroy()
      cta.destroy()
    }
  }
}
